//! Items that were edited in two places. Nothing is thrown away before the user chose.

use super::{
    Contents,
    changes::{self, Entry, State, Vv, compare, merged},
    items::{self, Schema},
};
use crate::{
    planning::roadmap::Roadmap,
    vault::{Changes, Error, Result, Vault, now},
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::{SqliteConnection, types::Json};
use std::cmp::Ordering;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Conflict {
    pub id: String,
    /// The table, such as `notes`
    pub kind: String,
    pub title: String,
    pub device: String,
    pub created_at: String,
    /// The version in this vault. Nothing when it was deleted here.
    pub mine: Option<String>,
    pub theirs: Option<String>,
    pub can_keep_both: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Choice {
    Mine,
    Theirs,
    Both,
}

/// `lasting`: only the user can settle it, later changes of the other device do not hold this version.
pub(super) async fn keep(c: &mut SqliteConnection, e: &Entry, lasting: bool) -> Result<()> {
    let device = if lasting { format!("!{}", Uuid::new_v4()) } else { e.device.clone() };
    sqlx::query("INSERT INTO sync_conflicts VALUES (?1, ?2, ?3, ?4, ?5, ?6) ON CONFLICT(tbl, row_id, device) DO UPDATE SET entry = ?5, created_at = ?6")
        .bind(Uuid::new_v4().to_string())
        .bind(&e.table)
        .bind(&e.id)
        .bind(device)
        .bind(Json(e))
        .bind(now())
        .execute(c)
        .await?;
    Ok(())
}

/// Forgets versions that the new one was made from.
pub(super) async fn settle(c: &mut SqliteConnection, table: &str, id: &str, vv: &Vv) -> Result<()> {
    let known: Vec<(String, Json<Entry>)> = sqlx::query_as("SELECT id, entry FROM sync_conflicts WHERE tbl = ? AND row_id = ? AND device NOT LIKE '!%'").bind(table).bind(id).fetch_all(&mut *c).await?;
    for (id, entry) in known {
        if matches!(compare(&entry.vv, vv), Some(Ordering::Less | Ordering::Equal)) {
            sqlx::query("DELETE FROM sync_conflicts WHERE id = ?").bind(id).execute(&mut *c).await?;
        }
    }
    Ok(())
}

/// Called before the interface overwrites an item. If a sync replaced it after the user began to type,
/// the replaced version would be lost, so it is kept as a conflict.
pub(crate) async fn keep_unseen(c: &mut SqliteConnection, table: &str, id: &str, rev: Option<i64>) -> Result<()> {
    let Some(rev) = rev else { return Ok(()) };
    let seen: Option<i64> = sqlx::query_scalar("SELECT seen_rev FROM sync_rows WHERE tbl = ? AND id = ?").bind(table).bind(id).fetch_optional(&mut *c).await?;
    if seen.is_none_or(|seen| seen <= rev) {
        return Ok(());
    }
    let schema = Schema::open(c, &Contents::ALL).await?;
    if let Some(row) = schema.read(c, table, id).await? {
        let vv = changes::state(c, table, id).await?.unwrap_or_default().vv;
        keep(c, &Entry { table: table.into(), id: id.into(), vv, device: String::new(), space: None, row: Some(row) }, true).await?;
    }
    // Later saves of the same text know about it
    sqlx::query("UPDATE sync_rows SET seen_rev = ? WHERE tbl = ? AND id = ?").bind(rev).bind(table).bind(id).execute(c).await?;
    Ok(())
}

fn text_of(value: &Value) -> String {
    match value {
        Value::Null => "none".into(),
        Value::String(s) if s.is_empty() => "empty".into(),
        Value::String(s) => s.clone(),
        other => other.to_string(),
    }
}

/// A note is shown as its text, everything else as the fields that differ.
fn shown(table: &str, row: &Value, other: Option<&Value>) -> String {
    if table == "notes" {
        let place = if row["trashed_at"].is_null() { "" } else { " (in Trash)" };
        return format!("{}{place}\n\n{}", text_of(&row["title"]), row["content"].as_str().unwrap_or_default());
    }
    if table == "roadmaps"
        && let Ok(plan) = serde_json::from_value::<Roadmap>(row.clone())
    {
        return plan.text();
    }
    let fields = row.as_object().into_iter().flatten();
    let differ = fields.filter(|(k, v)| !matches!(k.as_str(), "id" | "version" | "updated_at" | "created_at") && !k.ends_with("_id") && other.is_none_or(|o| o[k.as_str()] != **v));
    let lines: Vec<String> = differ.map(|(k, v)| format!("{}: {}", k.replace('_', " "), text_of(v))).collect();
    if lines.is_empty() { "Only its place differs".into() } else { lines.join("\n") }
}

const COPIED: [&str; 5] = ["notes", "tasks", "events", "roadmaps", "mind_cards"];

pub(super) async fn list(c: &mut SqliteConnection, device_name: impl Fn(&str) -> String) -> Result<Vec<Conflict>> {
    let rows: Vec<(String, String, Json<Entry>)> = sqlx::query_as("SELECT id, created_at, entry FROM sync_conflicts ORDER BY created_at DESC").fetch_all(&mut *c).await?;
    if rows.is_empty() {
        return Ok(Vec::new());
    }
    let schema = Schema::open(c, &Contents::ALL).await?;
    let mut found = Vec::new();
    for (id, created_at, Json(e)) in rows {
        let ours = schema.read(c, &e.table, &e.id).await?;
        let any = ours.as_ref().or(e.row.as_ref());
        let title = any.and_then(|r| ["title", "name", "exercise", "content", "date", "key"].iter().find_map(|k| r[*k].as_str())).unwrap_or("Untitled");
        found.push(Conflict {
            id,
            title: title.lines().next().unwrap_or_default().chars().take(80).collect(),
            device: device_name(&e.device),
            created_at,
            mine: ours.as_ref().map(|r| shown(&e.table, r, e.row.as_ref())),
            theirs: e.row.as_ref().map(|r| shown(&e.table, r, ours.as_ref())),
            can_keep_both: ours.is_some() && e.row.is_some() && COPIED.contains(&e.table.as_str()),
            kind: e.table,
        });
    }
    Ok(found)
}

/// Writes the other version beside ours, with an id of its own.
async fn copy(c: &mut SqliteConnection, schema: &Schema, e: &Entry) -> Result<(String, String)> {
    let mut row = e.row.clone().ok_or_else(|| Error::msg("The other version is a deletion, so there is nothing to keep."))?;
    let id = Uuid::new_v4().to_string();
    if e.table == "roadmaps" {
        // Its stages and milestones need new ids too
        let plan: Roadmap = serde_json::from_value(row.clone()).map_err(|e| Error::msg(e.to_string()))?;
        let mut text = row.to_string().replace(&e.id, &id);
        for old in plan.statuses.iter().map(|s| &s.id).chain(plan.stages.iter().map(|s| &s.id)).chain(plan.milestones.iter().map(|m| &m.id)) {
            text = text.replace(&format!("\"{}\"", old.replace(&e.id, &id)), &format!("\"{}\"", Uuid::new_v4()));
        }
        row = serde_json::from_str(&text).map_err(|e| Error::msg(e.to_string()))?;
        row["title"] = format!("{} (other version)", plan.title).into();
        // The files belong to the stages of the first one
        for stage in row["stages"].as_array_mut().into_iter().flatten() {
            stage["attachments"] = Value::Array(Vec::new());
        }
    } else {
        row["id"] = id.clone().into();
        match e.table.as_str() {
            "notes" => {
                row["title"] = crate::notes::free_title(c, &id, &format!("{} (other version)", text_of(&row["title"]))).await?.into();
                row["daily_date"] = Value::Null;
            }
            "tasks" => row["position"] = Value::Null,
            "events" => row["uid"] = format!("{id}@rnote").into(),
            "mind_cards" => row["y"] = (row["y"].as_f64().unwrap_or_default() + row["height"].as_f64().unwrap_or_default() + 20.0).into(),
            _ => {}
        }
    }
    // What it pointed at may be gone by now
    for link in &schema.get(&e.table).expect("the table is known").links {
        if !link.required && row[&link.column].as_str().is_some() && !schema.exists(c, &link.table, row[&link.column].as_str().unwrap_or_default()).await? {
            row[&link.column] = Value::Null;
        }
    }
    schema.put(c, &e.table, &row).await?;
    Ok((e.table.clone(), id))
}

impl Vault {
    pub async fn resolve_conflict(&self, id: &str, choice: Choice) -> Result<Changes> {
        let mut tx = self.pool.begin().await?;
        let Json(e): Json<Entry> = sqlx::query_scalar("SELECT entry FROM sync_conflicts WHERE id = ?").bind(id).fetch_one(&mut *tx).await?;
        let schema = Schema::open(&mut tx, &Contents::ALL).await?;
        let mut touched = vec![(e.table.clone(), e.id.clone())];
        match (choice, &e.row) {
            (Choice::Mine, _) => {}
            (Choice::Both, _) => touched.push(copy(&mut tx, &schema, &e).await?),
            (Choice::Theirs, Some(row)) => schema.put(&mut tx, &e.table, row).await?,
            (Choice::Theirs, None) => {
                if e.table == "notes" {
                    sqlx::query("DELETE FROM tasks WHERE note_id = ? AND position IS NOT NULL").bind(&e.id).execute(&mut *tx).await?;
                    sqlx::query("UPDATE tasks SET note_id = NULL WHERE note_id = ?").bind(&e.id).execute(&mut *tx).await?;
                    sqlx::query("UPDATE events SET note_id = NULL WHERE note_id = ?").bind(&e.id).execute(&mut *tx).await?;
                }
                schema.get(&e.table).ok_or_else(|| Error::msg("The item is of an unknown kind."))?.delete(&mut tx, &e.id).await?;
            }
        }
        // The decision counts as an edit that knows both versions
        let old = changes::state(&mut tx, &e.table, &e.id).await?.unwrap_or_default();
        let deleted = schema.read(&mut tx, &e.table, &e.id).await?.is_none();
        changes::set_state(&mut tx, &e.table, &e.id, &State { vv: merged(&old.vv, &e.vv), hash: None, dirty: true, queued: true, deleted }, 0).await?;
        sqlx::query("DELETE FROM sync_conflicts WHERE id = ?").bind(id).execute(&mut *tx).await?;
        items::refresh(&mut tx, &touched).await?;
        changes::tidy(&mut tx, &touched).await?;
        tx.commit().await.map_err(|e| match e {
            sqlx::Error::Database(e) if e.is_foreign_key_violation() => Error::msg("What this item belongs to no longer exists, so that version cannot be used."),
            e => e.into(),
        })?;
        self.load().await
    }
}
