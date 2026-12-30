//! Finding out what changed here, and taking in what changed elsewhere.
//!
//! Every item carries a version vector: how often each device has edited it. If one vector is ahead in
//! every place, that version is newer. If each is ahead somewhere, both were edited apart: a conflict.

use super::{
    Config,
    conflicts,
    items::{self, Schema, hash, same},
};
use crate::vault::Result;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::{AssertSqlSafe, SqliteConnection, types::Json};
use std::{
    cmp::Ordering,
    collections::{BTreeMap, HashSet},
};

pub(super) type Vv = BTreeMap<String, u64>;

/// Changes in one file
pub(super) const CHUNK: usize = 1000;
/// How long an item waits for an optional partner, such as the note of a task
const PATIENCE: i64 = 10 * 60 * 1000;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub(super) struct Entry {
    #[serde(rename = "t")]
    pub table: String,
    pub id: String,
    #[serde(rename = "v")]
    pub vv: Vv,
    #[serde(rename = "d")]
    pub device: String,
    #[serde(rename = "s", default)]
    pub space: Option<String>,
    /// Nothing when the item was deleted
    #[serde(rename = "r")]
    pub row: Option<Value>,
}

#[derive(Debug, Default, Clone, sqlx::FromRow)]
pub(super) struct State {
    #[sqlx(json)]
    pub vv: Vv,
    pub hash: Option<String>,
    pub dirty: bool,
    pub queued: bool,
    pub deleted: bool,
}

/// None when both were edited apart
pub(super) fn compare(a: &Vv, b: &Vv) -> Option<Ordering> {
    let ahead = |x: &Vv, y: &Vv| x.iter().any(|(device, n)| *n > y.get(device).copied().unwrap_or(0));
    match (ahead(a, b), ahead(b, a)) {
        (false, false) => Some(Ordering::Equal),
        (true, false) => Some(Ordering::Greater),
        (false, true) => Some(Ordering::Less),
        (true, true) => None,
    }
}

pub(super) fn merged(a: &Vv, b: &Vv) -> Vv {
    let mut all = a.clone();
    for (device, n) in b {
        let known = all.entry(device.clone()).or_default();
        *known = (*known).max(*n);
    }
    all
}

pub(super) async fn state(c: &mut SqliteConnection, table: &str, id: &str) -> Result<Option<State>> {
    Ok(sqlx::query_as("SELECT vv, hash, dirty, queued, deleted FROM sync_rows WHERE tbl = ? AND id = ?").bind(table).bind(id).fetch_optional(c).await?)
}

pub(super) async fn set_state(c: &mut SqliteConnection, table: &str, id: &str, s: &State, rev: i64) -> Result<()> {
    sqlx::query(
        "INSERT INTO sync_rows (tbl, id, vv, hash, dirty, queued, deleted, changed_at, seen_rev) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
         ON CONFLICT(tbl, id) DO UPDATE SET vv = ?3, hash = ?4, dirty = ?5, queued = ?6, deleted = ?7, skipped = 0, changed_at = MAX(changed_at, ?8), seen_rev = MAX(seen_rev, ?9)",
    )
    .bind(table)
    .bind(id)
    .bind(Json(&s.vv))
    .bind(&s.hash)
    .bind(s.dirty)
    .bind(s.queued)
    .bind(s.deleted)
    .bind(if rev > 0 { super::millis() } else { 0 })
    .bind(rev)
    .execute(c)
    .await?;
    Ok(())
}

/// An edit made while triggers are off
async fn mark(c: &mut SqliteConnection, table: &str, id: &str) -> Result<()> {
    sqlx::query("INSERT INTO sync_rows (tbl, id, dirty, changed_at) VALUES (?1, ?2, 1, ?3) ON CONFLICT(tbl, id) DO UPDATE SET dirty = 1, skipped = 0, changed_at = ?3")
        .bind(table)
        .bind(id)
        .bind(super::millis())
        .execute(c)
        .await?;
    Ok(())
}

/// Counts an edit of this device if the item really differs from the last version. Says if anything has to be sent.
fn stamp(s: &mut State, row: Option<&Value>, me: &str) {
    let hash = row.map(hash);
    if s.dirty && (hash.is_none() || s.hash != hash) {
        *s.vv.entry(me.into()).or_default() += 1;
        s.queued = true;
    }
    s.hash = hash;
    s.deleted = row.is_none();
    s.dirty = false;
}

/// Puts every change that the sync folder lacks into the outbox.
pub(super) async fn collect(c: &mut SqliteConnection, config: &Config, schema: &Schema, me: &str) -> Result<()> {
    let rows: Vec<(String, String)> = sqlx::query_as("SELECT tbl, id FROM sync_rows WHERE (dirty OR queued) AND NOT skipped").fetch_all(&mut *c).await?;
    let mut entries = Vec::new();
    for (table, id) in rows {
        let skip = "UPDATE sync_rows SET skipped = 1 WHERE tbl = ? AND id = ?";
        if schema.get(&table).is_none() {
            sqlx::query(skip).bind(&table).bind(&id).execute(&mut *c).await?;
            continue;
        }
        let row = schema.read(c, &table, &id).await?;
        let space = match &row {
            Some(row) => schema.space_of(c, &table, row).await?,
            None => None,
        };
        if !config.selects(space.as_deref()) || (row.is_none() && schema.exists(c, &table, &id).await?) {
            sqlx::query(skip).bind(&table).bind(&id).execute(&mut *c).await?;
            continue;
        }
        let mut s = state(c, &table, &id).await?.unwrap_or_default();
        if row.is_none() && s.vv.is_empty() && !super::SEEDS.iter().any(|(t, seed, _)| *t == table && *seed == id) {
            // It came and went without anyone else seeing it
            sqlx::query("DELETE FROM sync_rows WHERE tbl = ? AND id = ?").bind(&table).bind(&id).execute(&mut *c).await?;
            continue;
        }
        stamp(&mut s, row.as_ref(), me);
        let send = std::mem::take(&mut s.queued);
        set_state(c, &table, &id, &s, 0).await?;
        if send {
            entries.push(Entry { table, id, vv: s.vv, device: me.into(), space, row });
        }
    }
    let place = |e: &Entry| schema.order.iter().position(|t| *t == e.table);
    entries.sort_by_key(place);
    for chunk in entries.chunks(CHUNK) {
        sqlx::query("INSERT INTO sync_outbox (body) VALUES (?)").bind(Json(chunk)).execute(&mut *c).await?;
    }
    Ok(())
}

enum Outcome {
    Done,
    /// What it belongs to is not here yet
    Wait,
    Delete,
}

struct Intake<'a> {
    schema: &'a Schema,
    me: &'a str,
    rev: i64,
    touched: Vec<(String, String)>,
}

impl Intake<'_> {
    async fn local(&self, c: &mut SqliteConnection, table: &str, id: &str) -> Result<(State, Option<Value>)> {
        let mut s = state(c, table, id).await?.unwrap_or_default();
        let row = self.schema.read(c, table, id).await?;
        if s.dirty {
            stamp(&mut s, row.as_ref(), self.me);
            set_state(c, table, id, &s, 0).await?;
        }
        Ok((s, row))
    }

    /// Compares the item with ours and writes it if it is newer.
    async fn take(&mut self, c: &mut SqliteConnection, e: &mut Entry, since: Option<i64>) -> Result<Outcome> {
        let (local, ours) = self.local(c, &e.table, &e.id).await?;
        match compare(&e.vv, &local.vv) {
            Some(Ordering::Less | Ordering::Equal) => return Ok(Outcome::Done),
            Some(Ordering::Greater) => {}
            None if e.table == "settings" || same(&e.table, &ours, &e.row) => {
                // Both devices have to pick the same one
                let theirs_wins = e.row.as_ref().map(items::plain_text) > ours.as_ref().map(items::plain_text);
                e.vv = merged(&e.vv, &local.vv);
                if !theirs_wins {
                    set_state(c, &e.table, &e.id, &State { vv: e.vv.clone(), ..local }, 0).await?;
                    return Ok(Outcome::Done);
                }
            }
            None => {
                conflicts::keep(c, e, false).await?;
                return Ok(Outcome::Done);
            }
        }
        if e.row.is_none() {
            return Ok(Outcome::Delete);
        }
        self.write(c, e, since).await
    }

    async fn write(&mut self, c: &mut SqliteConnection, e: &Entry, since: Option<i64>) -> Result<Outcome> {
        let given = e.row.as_ref().expect("only rows are written");
        let mut row = given.clone();
        let mut changed = false;
        let table = self.schema.get(&e.table).expect("the table was checked");
        let space = if e.table == "roadmaps" { "spaceId" } else { "space_id" };
        for link in &table.links {
            let column = if link.column == "space_id" { space } else { &link.column };
            let Some(parent) = row[column].as_str().map(String::from) else { continue };
            if self.schema.exists(c, &link.table, &parent).await? {
                continue;
            }
            let deleted = state(c, &link.table, &parent).await?.is_some_and(|s| s.deleted);
            if link.table == "spaces" && deleted {
                let Some(other) = fallback(c, &parent).await? else { return Ok(Outcome::Wait) };
                row[column] = other.into();
                changed = true;
            } else if !link.required && (deleted || since.is_some_and(|s| super::millis() - s > PATIENCE)) {
                row[column] = Value::Null;
                if e.table == "tasks" && link.table == "notes" {
                    row["position"] = Value::Null;
                }
                changed |= deleted;
            } else {
                return Ok(Outcome::Wait);
            }
        }
        changed |= self.make_room(c, e, &mut row).await?;
        self.schema.put(c, &e.table, &row).await?;
        // The hash is that of the version that came, so a change made here is found and sent
        let hash = if changed { Some(hash(given)) } else { self.schema.read(c, &e.table, &e.id).await?.as_ref().map(hash) };
        set_state(c, &e.table, &e.id, &State { vv: e.vv.clone(), hash, dirty: changed, queued: false, deleted: false }, self.rev).await?;
        conflicts::settle(c, &e.table, &e.id, &e.vv).await?;
        self.touched.push((e.table.clone(), e.id.clone()));
        Ok(Outcome::Done)
    }

    /// Two devices can each make a note for the same day, or import the same event. Both stay. The smaller id keeps
    /// the day or the uid, so every device comes to the same result.
    async fn make_room(&mut self, c: &mut SqliteConnection, e: &Entry, row: &mut Value) -> Result<bool> {
        let column = match e.table.as_str() {
            "notes" => "daily_date",
            "events" => "uid",
            _ => return Ok(false),
        };
        let table = &e.table;
        let sql = format!("SELECT id FROM {table} WHERE {column} = ? AND id != ?");
        let other: Option<String> = sqlx::query_scalar(AssertSqlSafe(sql)).bind(row[column].as_str()).bind(&e.id).fetch_optional(&mut *c).await?;
        let Some(other) = other else { return Ok(false) };
        let changed = |id: &str| if column == "uid" { Value::from(format!("{}-{id}", row[column].as_str().unwrap_or_default())) } else { Value::Null };
        if other < e.id {
            row[column] = changed(&e.id);
            return Ok(true);
        }
        let value = changed(&other);
        sqlx::query(AssertSqlSafe(format!("UPDATE {table} SET {column} = ? WHERE id = ?"))).bind(value.as_str()).bind(&other).execute(&mut *c).await?;
        mark(c, table, &other).await?;
        self.touched.push((table.clone(), other));
        Ok(false)
    }

    /// Deletes the item, unless something here still belongs to it that the other device did not know.
    async fn remove(&mut self, c: &mut SqliteConnection, e: &Entry) -> Result<()> {
        let table = self.schema.get(&e.table).expect("the table was checked");
        let mut held = false;
        for name in &self.schema.order {
            for link in self.schema.tables[name].links.iter().filter(|l| l.table == e.table) {
                let key = &self.schema.tables[name].key;
                let ids: Vec<String> = sqlx::query_scalar(AssertSqlSafe(format!("SELECT \"{key}\" FROM \"{name}\" WHERE \"{}\" = ?", link.column))).bind(&e.id).fetch_all(&mut *c).await?;
                if ids.is_empty() {
                    continue;
                }
                if link.cascade {
                    held = true;
                    continue;
                }
                let other = if link.table == "spaces" { fallback(c, &e.id).await? } else { None };
                if link.required && other.is_none() {
                    held = true;
                    continue;
                }
                let also = if *name == "tasks" && link.table == "notes" { ", position = NULL" } else { "" };
                let sql = format!("UPDATE \"{name}\" SET \"{0}\" = ?{also} WHERE \"{0}\" = ?", link.column);
                sqlx::query(AssertSqlSafe(sql)).bind(&other).bind(&e.id).execute(&mut *c).await?;
                for id in ids {
                    mark(c, name, &id).await?;
                    self.touched.push((name.to_string(), id));
                }
            }
        }
        if held {
            return conflicts::keep(c, e, false).await;
        }
        table.delete(c, &e.id).await?;
        set_state(c, &e.table, &e.id, &State { vv: e.vv.clone(), deleted: true, ..Default::default() }, self.rev).await?;
        conflicts::settle(c, &e.table, &e.id, &e.vv).await?;
        self.touched.push((e.table.clone(), e.id.clone()));
        Ok(())
    }
}

async fn fallback(c: &mut SqliteConnection, not: &str) -> Result<Option<String>> {
    Ok(sqlx::query_scalar("SELECT id FROM spaces WHERE id != ? ORDER BY position, id").bind(not).fetch_optional(c).await?)
}

/// Takes in changes of other devices. Returns the items that are different now.
pub(super) async fn apply(c: &mut SqliteConnection, schema: &Schema, config: &Config, me: &str, entries: Vec<Entry>, rev: i64) -> Result<Vec<(String, String)>> {
    let earlier: Vec<(Json<Entry>, i64)> = sqlx::query_as("SELECT entry, since FROM sync_waiting").fetch_all(&mut *c).await?;
    sqlx::query("DELETE FROM sync_waiting").execute(&mut *c).await?;
    let mut left: Vec<(Entry, Option<i64>)> = earlier.into_iter().map(|(e, since)| (e.0, Some(since))).chain(entries.into_iter().map(|e| (e, None))).collect();
    left.retain(|(e, _)| schema.get(&e.table).is_some() && config.selects(e.space.as_deref()) && (e.table != "settings" || items::SETTINGS.contains(&e.id.as_str())));
    // Of several versions in one go only the last ones count
    let mut last: BTreeMap<(String, String), Vec<(Entry, Option<i64>)>> = BTreeMap::new();
    for (e, since) in left {
        let known = last.entry((e.table.clone(), e.id.clone())).or_default();
        if !known.iter().any(|(k, _)| matches!(compare(&k.vv, &e.vv), Some(Ordering::Greater | Ordering::Equal))) {
            known.retain(|(k, _)| compare(&k.vv, &e.vv) != Some(Ordering::Less));
            known.push((e, since));
        }
    }
    let mut left: Vec<_> = last.into_values().flatten().collect();
    let place = |table: &str| schema.order.iter().position(|t| *t == table);
    left.sort_by_key(|(e, _)| place(&e.table));

    let mut intake = Intake { schema, me, rev, touched: Vec::new() };
    let mut deletions = Vec::new();
    // An item can come before its parent, so this goes on for as long as it helps
    loop {
        let before = left.len();
        let mut waiting = Vec::new();
        for (mut e, since) in left {
            match intake.take(c, &mut e, since).await? {
                Outcome::Done => {}
                Outcome::Wait => waiting.push((e, since)),
                Outcome::Delete => deletions.push(e),
            }
        }
        left = waiting;
        if left.is_empty() || left.len() == before {
            break;
        }
    }
    // What belongs to something goes first, inner folders and goals before outer ones
    deletions.sort_by_key(|e| std::cmp::Reverse(place(&e.table)));
    while !deletions.is_empty() {
        let gone: HashSet<(String, String)> = deletions.iter().map(|e| (e.table.clone(), e.id.clone())).collect();
        let (mut now, mut later) = (Vec::new(), Vec::new());
        for e in deletions {
            let nested = match e.table.as_str() {
                "folders" | "goals" => {
                    let sql = format!("SELECT id FROM {} WHERE parent_id = ?", e.table);
                    let inside: Vec<String> = sqlx::query_scalar(AssertSqlSafe(sql)).bind(&e.id).fetch_all(&mut *c).await?;
                    inside.into_iter().any(|id| id != e.id && gone.contains(&(e.table.clone(), id)))
                }
                _ => false,
            };
            if nested { later.push(e) } else { now.push(e) }
        }
        if now.is_empty() {
            std::mem::swap(&mut now, &mut later);
        }
        for mut e in now {
            // An edit from another file may have come in between
            if let Outcome::Delete = intake.take(c, &mut e, None).await? {
                intake.remove(c, &e).await?;
            }
        }
        deletions = later;
    }
    for (e, since) in left {
        // Of two versions that wait, the newer one stays
        let known: Option<Json<Entry>> = sqlx::query_scalar("SELECT entry FROM sync_waiting WHERE tbl = ? AND id = ?").bind(&e.table).bind(&e.id).fetch_optional(&mut *c).await?;
        if known.is_some_and(|k| compare(&e.vv, &k.0.vv) != Some(Ordering::Greater)) {
            continue;
        }
        sqlx::query("INSERT OR REPLACE INTO sync_waiting VALUES (?, ?, ?, ?)").bind(&e.table).bind(&e.id).bind(Json(&e)).bind(since.unwrap_or_else(super::millis)).execute(&mut *c).await?;
    }
    Ok(intake.touched)
}

/// Repairs what is fine on each device alone but not together. These are edits of this device, so triggers are on again.
pub(super) async fn tidy(c: &mut SqliteConnection, touched: &[(String, String)]) -> Result<()> {
    items::refresh(c, touched).await?;
    let mut touched = touched.to_vec();
    for (_, id) in touched.clone().iter().filter(|(table, _)| table == "tasks") {
        let note: Option<String> = sqlx::query_scalar("SELECT note_id FROM tasks WHERE id = ? AND position IS NOT NULL AND note_id IS NOT NULL").bind(id).fetch_optional(&mut *c).await?;
        if let Some(note) = note.map(|id| ("notes".to_string(), id)).filter(|n| !touched.contains(n)) {
            touched.push(note);
        }
    }
    for (table, id) in &touched {
        match table.as_str() {
            // Each device moved one folder into the other
            "folders" => {
                let mut seen = vec![id.clone()];
                let mut at = id.clone();
                while let Some(parent) = sqlx::query_scalar::<_, Option<String>>("SELECT parent_id FROM folders WHERE id = ?").bind(&at).fetch_optional(&mut *c).await?.flatten() {
                    if let Some(start) = seen.iter().position(|s| *s == parent) {
                        let first = seen[start..].iter().min().expect("the loop has a folder");
                        sqlx::query("UPDATE folders SET parent_id = NULL WHERE id = ?").bind(first).execute(&mut *c).await?;
                        break;
                    }
                    seen.push(parent.clone());
                    at = parent;
                }
            }
            "notes" => {
                let live: Option<(String, String)> = sqlx::query_as("SELECT title, title_key FROM notes WHERE id = ? AND trashed_at IS NULL").bind(id).fetch_optional(&mut *c).await?;
                let Some((title, key)) = live else { continue };
                // Links go by title, so two live notes cannot share one
                let twin: Option<String> = sqlx::query_scalar("SELECT id FROM notes WHERE title_key = ? AND id != ? AND trashed_at IS NULL ORDER BY id").bind(&key).bind(id).fetch_optional(&mut *c).await?;
                if let Some(twin) = twin {
                    let second = id.max(&twin);
                    let title = crate::notes::free_title(c, second, &title).await?;
                    sqlx::query("UPDATE notes SET title = ?, title_key = ? WHERE id = ?").bind(&title).bind(crate::text::title_key(&title)).bind(second).execute(&mut *c).await?;
                    crate::notes::index(c, second).await?;
                }
                crate::tasks::sync(c, id).await?;
            }
            _ => {}
        }
    }
    Ok(())
}
