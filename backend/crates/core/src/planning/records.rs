//! The rows of Mindnotes, Sport Plan, Academic Plan, Habit Tracker, Goals and Reading.

use crate::{
    rows::Table,
    vault::{Changes, Error, Result, Vault},
};
use serde::Deserialize;
use serde_json::Value;
use sqlx::SqliteConnection;
use std::collections::{BTreeMap, HashSet};

/// What comes first is what the others belong to.
pub(crate) const TABLES: [&str; 19] = [
    "plans",
    "mind_cards",
    "mind_edges",
    "sport_daily",
    "workouts",
    "exercise_sets",
    "meals",
    "courses",
    "course_topics",
    "course_schedule",
    "exams",
    "study_sessions",
    "habits",
    "habit_entries",
    "goals",
    "goal_milestones",
    "books",
    "reading_entries",
    "book_quotes",
];

pub type Records = BTreeMap<String, Vec<Value>>;

#[derive(Debug, Deserialize)]
pub struct Save {
    pub table: String,
    pub record: Value,
    /// The sync the interface had seen when the edit began
    pub rev: Option<i64>,
}

#[derive(Debug, Deserialize)]
pub struct Removal {
    pub table: String,
    pub id: String,
}

pub(crate) fn known(table: &str) -> Result<()> {
    if TABLES.contains(&table) { Ok(()) } else { Err(Error::msg(format!("There is no table {table}."))) }
}

pub(crate) async fn all(c: &mut SqliteConnection) -> Result<Records> {
    let mut found = Records::new();
    for name in TABLES {
        found.insert(name.into(), Table::open(c, name).await?.all(c, true).await?);
    }
    Ok(found)
}

pub(crate) async fn table(c: &mut SqliteConnection, name: &str) -> Result<Records> {
    known(name)?;
    Ok(Records::from([(name.to_string(), Table::open(c, name).await?.all(c, true).await?)]))
}

/// Every file beside the vault that something still names
pub(crate) async fn files(c: &mut SqliteConnection) -> Result<HashSet<String>> {
    let sql = "SELECT id FROM attachments UNION SELECT a.value ->> '$.id' FROM roadmap_stages s, json_each(s.attachments) a UNION SELECT cover FROM books WHERE cover IS NOT NULL";
    Ok(sqlx::query_scalar::<_, String>(sql).fetch_all(c).await?.into_iter().collect())
}

/// Every row that belongs to a plan, parents first
pub(crate) async fn inside(c: &mut SqliteConnection, plan_id: &str) -> Result<Vec<(&'static str, Value)>> {
    let mut found = Vec::new();
    let mut ids: HashSet<String> = HashSet::from([plan_id.to_string()]);
    for name in &TABLES[1..] {
        let table = Table::open(c, name).await?;
        for row in table.all(c, false).await? {
            if table.links.iter().any(|l| l.required && row[&l.column].as_str().is_some_and(|id| ids.contains(id))) {
                ids.extend(row[&table.key].as_str().map(String::from));
                found.push((*name, row));
            }
        }
    }
    Ok(found)
}

/// Which rows of a plan to describe
#[derive(Debug, Default)]
pub struct Part {
    pub table: Option<String>,
    pub from: Option<String>,
    pub to: Option<String>,
}

/// A plan as text for an agent. Names the tables as headings and keeps the ids, which changes need.
pub(crate) async fn describe(c: &mut SqliteConnection, plan_id: &str, part: &Part) -> Result<Option<String>> {
    let Some(plan) = Table::open(c, "plans").await?.one(c, false, plan_id).await? else {
        let known: Option<String> = sqlx::query_scalar("SELECT id FROM roadmaps WHERE id = ?").bind(plan_id).fetch_optional(&mut *c).await?;
        return match known {
            Some(id) => Ok(Some(super::roadmap::one(c, &id).await?.text())),
            None => Ok(None),
        };
    };
    let mut out = format!("{} ({})\n", plan["title"].as_str().unwrap_or_default(), plan["template"].as_str().unwrap_or_default());
    if plan["settings"].as_object().is_some_and(|s| !s.is_empty()) {
        out += &format!("settings: {}\n", plan["settings"]);
    }
    let mut heading = "";
    let mut left_out: HashSet<String> = HashSet::new();
    for (name, mut row) in inside(c, plan_id).await? {
        let outside = row["date"].as_str().is_some_and(|d| part.from.as_deref().is_some_and(|f| d < f) || part.to.as_deref().is_some_and(|t| d > t));
        let Some(fields) = row.as_object_mut() else { continue };
        // What belongs to a day that was not asked for goes with it
        if outside || fields.iter().any(|(k, v)| k.ends_with("_id") && v.as_str().is_some_and(|id| left_out.contains(id))) {
            left_out.extend(fields["id"].as_str().map(String::from));
            continue;
        }
        if part.table.as_ref().is_some_and(|t| t != name) {
            continue;
        }
        // Places on the board and looks mean nothing to a reader
        fields.retain(|k, v| !v.is_null() && !["plan_id", "x", "y", "width", "height", "position", "color", "icon", "cover", "note_ids", "task_ids", "note_id", "task_id", "event_id", "created_at", "updated_at"].contains(&k.as_str()));
        if name != heading {
            heading = name;
            out += &format!("{name}:\n");
        }
        out += &format!("- {row}\n");
    }
    Ok(Some(out))
}

impl Vault {
    pub async fn describe_plan(&self, id: &str, part: &Part) -> Result<Option<String>> {
        describe(&mut *self.pool.acquire().await?, id, part).await
    }

    pub(crate) fn remove_files<'a>(&self, ids: impl Iterator<Item = &'a String>) {
        for id in ids {
            // Nothing refers to it any more, a leftover file does no harm
            let _ = std::fs::remove_file(self.attachment_path(id));
        }
    }

    /// Saves and deletes rows together. What belongs to a deleted row goes with it.
    pub async fn change_records(&self, save: Vec<Save>, delete: Vec<Removal>) -> Result<Changes> {
        let mut tx = self.pool.begin().await?;
        sqlx::query("PRAGMA defer_foreign_keys = ON").execute(&mut *tx).await?;
        let before = if delete.iter().any(|d| ["plans", "books"].contains(&d.table.as_str())) || save.iter().any(|s| s.table == "books") { files(&mut tx).await? } else { HashSet::new() };
        let mut records = Records::new();
        for Save { table, record, rev } in &save {
            known(table)?;
            let id = record["id"].as_str().filter(|id| !id.is_empty()).ok_or_else(|| Error::msg("The entry has no id."))?;
            crate::sync::keep_unseen(&mut tx, table, id, *rev).await?;
            let open = Table::open(&mut tx, table).await?;
            open.put(&mut tx, true, record).await?;
            records.entry(table.clone()).or_default().extend(open.one(&mut tx, true, id).await?);
        }
        for Removal { table, id } in &delete {
            known(table)?;
            Table::open(&mut tx, table).await?.delete(&mut tx, id).await?;
        }
        let after = if before.is_empty() { HashSet::new() } else { files(&mut tx).await? };
        tx.commit().await.map_err(|e| match e {
            sqlx::Error::Database(e) if e.is_foreign_key_violation() => Error::msg("What this entry belongs to no longer exists."),
            e => e.into(),
        })?;
        self.remove_files(before.difference(&after));
        Ok(Changes { records, removed: delete.into_iter().map(|d| d.id).collect(), ..Default::default() })
    }
}
