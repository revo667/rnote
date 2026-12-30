//! What is synced: which tables, which of their columns, and how one item is read and written.

use super::{Config, Contents};
use crate::{
    planning::{records, roadmap},
    rows::Table,
    text,
    vault::{Error, Result},
};
use serde_json::Value;
use sha2::{Digest, Sha256};
use sqlx::{AssertSqlSafe, SqliteConnection};
use std::collections::{HashMap, HashSet};

#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) enum Group {
    Spaces,
    Notes,
    Tasks,
    Calendar,
    Attachments,
    Planning,
    Preferences,
    Ai,
}

/// What comes first is what the others belong to.
const TABLES: [(&str, Group); 12] = [
    ("spaces", Group::Spaces),
    ("folders", Group::Notes),
    ("notes", Group::Notes),
    ("attachments", Group::Attachments),
    ("tasks", Group::Tasks),
    ("events", Group::Calendar),
    ("roadmaps", Group::Planning),
    ("roadmap_templates", Group::Planning),
    ("settings", Group::Preferences),
    ("ai_threads", Group::Ai),
    ("ai_messages", Group::Ai),
    ("ai_proposals", Group::Ai),
];

/// The other settings are about this Mac: paths of programs, open panels, recent searches.
pub(super) const SETTINGS: [&str; 3] = ["preferences", "theme", "todayPlans"];

/// These make no difference to the user. When nothing else differs, the versions are the same.
const QUIET: [&str; 4] = ["updated_at", "updatedAt", "version", "position"];

pub(crate) fn tables() -> impl Iterator<Item = (&'static str, Group)> {
    TABLES.into_iter().chain(records::TABLES.into_iter().map(|t| (t, Group::Planning)))
}

impl Contents {
    pub(super) fn has(&self, group: Group) -> bool {
        match group {
            Group::Spaces => true,
            Group::Notes => self.notes,
            Group::Tasks => self.tasks,
            Group::Calendar => self.calendar,
            // An attachment belongs to a note
            Group::Attachments => self.attachments && self.notes,
            Group::Planning => self.planning,
            Group::Preferences => self.preferences,
            Group::Ai => self.ai,
        }
    }
}

pub(crate) struct Schema {
    pub tables: HashMap<&'static str, Table>,
    pub order: Vec<&'static str>,
    contents: Contents,
}

fn canonical(value: &Value, out: &mut String) {
    match value {
        Value::Object(fields) => {
            let mut keys: Vec<&String> = fields.keys().collect();
            keys.sort();
            out.push('{');
            for key in keys {
                out.push_str(&Value::from(key.as_str()).to_string());
                out.push(':');
                canonical(&fields[key], out);
                out.push(',');
            }
            out.push('}');
        }
        Value::Array(items) => {
            out.push('[');
            for item in items {
                canonical(item, out);
                out.push(',');
            }
            out.push(']');
        }
        other => out.push_str(&other.to_string()),
    }
}

/// The same text for the same row on every device
pub(super) fn plain_text(row: &Value) -> String {
    let mut out = String::new();
    canonical(row, &mut out);
    out
}

pub(super) fn hash(row: &Value) -> String {
    super::folder::hex(&Sha256::digest(plain_text(row)))
}

/// Leaves out what the user would not call a difference. Of a moment like `completed_at` only counts whether there is one.
fn loud(row: &Value) -> Value {
    match row {
        Value::Object(fields) => fields
            .iter()
            .filter(|(k, _)| !QUIET.contains(&k.as_str()))
            .map(|(k, v)| (k.clone(), if k.ends_with("_at") || k.ends_with("At") { Value::Bool(!v.is_null()) } else { loud(v) }))
            .collect(),
        Value::Array(items) => items.iter().map(loud).collect(),
        other => other.clone(),
    }
}

/// Fields that only one side has are contents the other device does not sync.
pub(super) fn same(table: &str, a: &Option<Value>, b: &Option<Value>) -> bool {
    match (a, b) {
        (Some(a), Some(b)) => {
            // The checkbox line in the note decides these
            let written = table == "tasks" && a["position"].is_i64() && b["position"].is_i64();
            let shown = |x: &Value, y: &Value| {
                let mut x = loud(x);
                if let Some(fields) = x.as_object_mut() {
                    fields.retain(|k, _| y.get(k).is_some() && !(written && ["title", "completed_at", "deleted_at"].contains(&k.as_str())));
                }
                plain_text(&x)
            };
            shown(a, b) == shown(b, a)
        }
        (None, None) => true,
        // A checkbox line that one side deleted and the other threw away with its note
        (Some(row), None) | (None, Some(row)) => table == "tasks" && (row["position"].is_i64() || !row["deleted_at"].is_null()),
    }
}

impl Schema {
    pub async fn open(c: &mut SqliteConnection, contents: &Contents) -> Result<Self> {
        let mut found = HashMap::new();
        let mut order = Vec::new();
        for (name, group) in tables() {
            if !contents.has(group) {
                continue;
            }
            let mut table = Table::open(c, name).await?;
            if name == "ai_threads" {
                // The session lives in the CLI of one Mac
                table.drop_columns(&["session_id", "session_agent"]);
            }
            // What points at contents that stay here is left as it is on both sides
            let away: Vec<String> = table.links.iter().filter(|l| tables().any(|(t, g)| t == l.table && !contents.has(g))).map(|l| l.column.clone()).collect();
            table.drop_columns(&away.iter().map(String::as_str).collect::<Vec<_>>());
            found.insert(name, table);
            order.push(name);
        }
        Ok(Self { tables: found, order, contents: contents.clone() })
    }

    pub fn get(&self, name: &str) -> Option<&Table> {
        self.tables.get(name)
    }

    /// The item as it travels, or nothing when it is gone or never leaves this Mac
    pub async fn read(&self, c: &mut SqliteConnection, name: &str, id: &str) -> Result<Option<Value>> {
        let Some(table) = self.get(name) else { return Ok(None) };
        if name == "roadmaps" {
            let known: Option<String> = sqlx::query_scalar("SELECT id FROM roadmaps WHERE id = ?").bind(id).fetch_optional(&mut *c).await?;
            return match known {
                Some(id) => Ok(serde_json::to_value(roadmap::one(c, &id).await?).ok()),
                None => Ok(None),
            };
        }
        let mut row = table.one(c, false, id).await?;
        if name == "settings" {
            if !SETTINGS.contains(&id) {
                return Ok(None);
            }
            if let Some(row) = &mut row
                && let Some(mut value) = row["value"].as_str().and_then(|t| serde_json::from_str::<Value>(t).ok())
            {
                if let Some(fields) = value.as_object_mut() {
                    fields.remove("vaultPath");
                }
                row["value"] = plain_json(&value).into();
            }
        }
        // A checkbox line travels with the text of its note
        if name == "tasks" && !self.contents.notes && row.as_ref().is_some_and(|r| !r["position"].is_null()) {
            return Ok(None);
        }
        Ok(row)
    }

    pub async fn put(&self, c: &mut SqliteConnection, name: &str, row: &Value) -> Result<()> {
        if name == "settings"
            && let Some(old) = sqlx::query_scalar::<_, Option<String>>("SELECT value ->> '$.vaultPath' FROM settings WHERE key = ? AND json_type(value) = 'object'").bind(row["key"].as_str()).fetch_optional(&mut *c).await?.flatten()
            && let Some(mut value) = row["value"].as_str().and_then(|t| serde_json::from_str::<Value>(t).ok())
        {
            value["vaultPath"] = old.into();
            let mut row = row.clone();
            row["value"] = value.to_string().into();
            return self.get(name).expect("the table was checked").put(c, false, &row).await;
        }
        if name != "roadmaps" {
            return self.get(name).ok_or_else(|| Error::msg("The item is of an unknown kind."))?.put(c, false, row).await;
        }
        let mut plan: roadmap::Roadmap = serde_json::from_value(row.clone()).map_err(|e| Error::msg(format!("A roadmap could not be read: {e}")))?;
        if !(self.contents.notes && self.contents.tasks)
            && let Some(old) = self.read(c, name, &plan.id).await?.and_then(|r| serde_json::from_value::<roadmap::Roadmap>(r).ok())
        {
            // Links to contents that are not synced stay as they are here
            for stage in &mut plan.stages {
                let Some(was) = old.stages.iter().find(|s| s.id == stage.id) else { continue };
                if !self.contents.notes {
                    stage.note_ids.clone_from(&was.note_ids);
                }
                if !self.contents.tasks {
                    stage.task_ids.clone_from(&was.task_ids);
                }
            }
        }
        roadmap::save(c, &plan).await?;
        sqlx::query("UPDATE roadmaps SET created_at = ?, updated_at = ? WHERE id = ?").bind(&plan.created_at).bind(&plan.updated_at).bind(&plan.id).execute(c).await?;
        Ok(())
    }

    /// The space an item is in, found through what it belongs to
    pub async fn space_of(&self, c: &mut SqliteConnection, name: &str, row: &Value) -> Result<Option<String>> {
        if name == "spaces" {
            return Ok(row["id"].as_str().map(String::from));
        }
        if let Some(space) = row["space_id"].as_str().or(row["spaceId"].as_str()) {
            return Ok(Some(space.into()));
        }
        let mut link = self.get(name).and_then(|t| t.links.iter().find(|l| l.required)).map(|l| (l.table.clone(), row[&l.column].as_str().unwrap_or_default().to_string()));
        while let Some((parent, id)) = link {
            let Some(table) = self.get(&parent) else { return Ok(None) };
            if table.columns.iter().any(|col| col.name == "space_id") {
                let sql = format!("SELECT space_id FROM \"{parent}\" WHERE \"{}\" = ?", table.key);
                return Ok(sqlx::query_scalar(AssertSqlSafe(sql)).bind(id).fetch_optional(c).await?);
            }
            let Some(up) = table.links.iter().find(|l| l.required) else { return Ok(None) };
            let sql = format!("SELECT \"{}\" FROM \"{parent}\" WHERE \"{}\" = ?", up.column, table.key);
            let next: Option<String> = sqlx::query_scalar(AssertSqlSafe(sql)).bind(id).fetch_optional(&mut *c).await?;
            link = next.map(|id| (up.table.clone(), id));
        }
        Ok(None)
    }

    pub async fn exists(&self, c: &mut SqliteConnection, name: &str, id: &str) -> Result<bool> {
        let Some(table) = self.get(name) else { return Ok(false) };
        let sql = format!("SELECT 1 FROM \"{name}\" WHERE \"{}\" = ?", table.key);
        Ok(sqlx::query_scalar::<_, i64>(AssertSqlSafe(sql)).bind(id).fetch_optional(c).await?.is_some())
    }

    pub async fn ids(&self, c: &mut SqliteConnection, name: &str) -> Result<Vec<String>> {
        let Some(table) = self.get(name) else { return Ok(Vec::new()) };
        Ok(sqlx::query_scalar(AssertSqlSafe(format!("SELECT \"{}\" FROM \"{name}\" ORDER BY rowid", table.key))).fetch_all(c).await?)
    }
}

fn plain_json(value: &Value) -> String {
    let sorted: std::collections::BTreeMap<&String, &Value> = value.as_object().into_iter().flatten().collect();
    if value.is_object() { serde_json::to_string(&sorted).unwrap_or_default() } else { value.to_string() }
}

impl Config {
    pub(super) fn selects(&self, space: Option<&str>) -> bool {
        match (&self.spaces, space) {
            (Some(chosen), Some(space)) => chosen.iter().any(|s| s == space),
            _ => true,
        }
    }
}

/// The files that belong to the chosen contents and spaces
pub(super) async fn files(c: &mut SqliteConnection, config: &Config) -> Result<HashSet<String>> {
    if !config.contents.attachments {
        return Ok(HashSet::new());
    }
    let mut parts = Vec::new();
    if config.contents.notes {
        parts.push("SELECT a.id, n.space_id FROM attachments a JOIN notes n ON n.id = a.note_id");
    }
    if config.contents.planning {
        parts.push("SELECT a.value ->> '$.id', r.space_id FROM roadmap_stages s JOIN roadmaps r ON r.id = s.roadmap_id, json_each(s.attachments) a");
        parts.push("SELECT b.cover, p.space_id FROM books b JOIN plans p ON p.id = b.plan_id WHERE b.cover IS NOT NULL");
    }
    if parts.is_empty() {
        return Ok(HashSet::new());
    }
    let rows: Vec<(String, String)> = sqlx::query_as(AssertSqlSafe(parts.join(" UNION "))).fetch_all(c).await?;
    Ok(rows.into_iter().filter(|(_, space)| config.selects(Some(space))).map(|(id, _)| id).collect())
}

/// Brings links and search in line with items that were written as plain rows.
pub(super) async fn refresh(c: &mut SqliteConnection, touched: &[(String, String)]) -> Result<()> {
    for (table, id) in touched {
        match table.as_str() {
            "notes" => {
                let trashed: Option<bool> = sqlx::query_scalar("SELECT trashed_at IS NOT NULL FROM notes WHERE id = ?").bind(id).fetch_optional(&mut *c).await?;
                match trashed {
                    Some(trashed) => {
                        // The key is worked out from the title
                        let title: String = sqlx::query_scalar("SELECT title FROM notes WHERE id = ?").bind(id).fetch_one(&mut *c).await?;
                        sqlx::query("UPDATE notes SET title_key = ?1 WHERE id = ?2 AND title_key != ?1").bind(text::title_key(&title)).bind(id).execute(&mut *c).await?;
                        crate::notes::index(c, id).await?;
                        crate::tasks::index_note(c, id, trashed).await?;
                    }
                    None => crate::search::remove(c, "note", id).await?,
                }
            }
            "tasks" => {
                let sql = "SELECT t.title FROM tasks t LEFT JOIN notes n ON n.id = t.note_id WHERE t.id = ? AND t.deleted_at IS NULL AND (t.position IS NULL OR n.trashed_at IS NULL)";
                match sqlx::query_scalar::<_, String>(sql).bind(id).fetch_optional(&mut *c).await? {
                    Some(title) => crate::search::put(c, "task", id, &text::plain(&title), &title).await?,
                    None => crate::search::remove(c, "task", id).await?,
                }
            }
            "events" => crate::calendar::index(c, id).await?,
            _ => {}
        }
    }
    Ok(())
}
