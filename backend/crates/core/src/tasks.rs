use crate::{
    text::{self, TaskLine},
    vault::{Changes, Error, Result, Vault, now},
};
use serde::{Deserialize, Serialize};
use sqlx::SqliteConnection;

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Task {
    pub id: String,
    pub space_id: String,
    pub note_id: Option<String>,
    /// Place among the checkbox lines of the note, empty when the task is not written in it
    pub position: Option<i64>,
    pub title: String,
    pub priority: String,
    pub due_date: Option<String>,
    pub due_time: Option<String>,
    pub duration_minutes: Option<i64>,
    pub completed: bool,
    pub completed_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewTask {
    pub id: String,
    pub space_id: String,
    pub note_id: Option<String>,
    pub title: String,
    pub priority: Option<String>,
    pub due_date: Option<String>,
    pub due_time: Option<String>,
    pub duration_minutes: Option<i64>,
}

fn present<'de, D: serde::Deserializer<'de>, T: Deserialize<'de>>(d: D) -> std::result::Result<Option<Option<T>>, D::Error> {
    Option::deserialize(d).map(Some)
}

/// A field that is present but null is cleared.
#[derive(Debug, Default, Clone, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TaskPatch {
    pub completed: Option<bool>,
    pub title: Option<String>,
    pub priority: Option<String>,
    #[serde(deserialize_with = "present")]
    pub due_date: Option<Option<String>>,
    #[serde(deserialize_with = "present")]
    pub due_time: Option<Option<String>>,
    #[serde(deserialize_with = "present")]
    pub duration_minutes: Option<Option<i64>>,
    #[serde(deserialize_with = "present")]
    pub note_id: Option<Option<String>>,
}

const TASK: &str = "SELECT t.id, t.space_id, t.note_id, t.position, t.title, t.priority, t.due_date, t.due_time, t.duration_minutes, t.completed_at IS NOT NULL AS completed, t.completed_at FROM tasks t";

pub(crate) async fn all(c: &mut SqliteConnection) -> Result<Vec<Task>> {
    let sql = format!(
        "{TASK} LEFT JOIN notes n ON n.id = t.note_id WHERE t.deleted_at IS NULL AND (t.position IS NULL OR n.trashed_at IS NULL)
         ORDER BY t.due_date IS NULL, t.due_date, t.due_time IS NULL, t.due_time, t.created_at"
    );
    Ok(sqlx::query_as(sqlx::AssertSqlSafe(sql)).fetch_all(c).await?)
}

pub(crate) async fn one(c: &mut SqliteConnection, id: &str) -> Result<Task> {
    let sql = format!("{TASK} WHERE t.id = ? AND t.deleted_at IS NULL");
    Ok(sqlx::query_as(sqlx::AssertSqlSafe(sql)).bind(id).fetch_one(c).await?)
}

fn date_ok(date: &Option<String>) -> Result<()> {
    match date {
        Some(d) if chrono::NaiveDate::parse_from_str(d, "%Y-%m-%d").is_err() => Err(Error::msg(format!("{d} is not a valid date."))),
        _ => Ok(()),
    }
}

fn time_ok(time: &Option<String>) -> Result<()> {
    match time {
        Some(t) if chrono::NaiveTime::parse_from_str(t, "%H:%M").is_err() => Err(Error::msg(format!("{t} is not a valid time."))),
        _ => Ok(()),
    }
}

/// How much of the longer text the two share at the start and the end, from 0 to 1.
fn likeness(a: &str, b: &str) -> f32 {
    let (a, b): (Vec<char>, Vec<char>) = (a.chars().collect(), b.chars().collect());
    let (short, long) = (a.len().min(b.len()), a.len().max(b.len()));
    let head = a.iter().zip(&b).take_while(|(x, y)| x == y).count();
    let tail = a.iter().rev().zip(b.iter().rev()).take_while(|(x, y)| x == y).count().min(short - head);
    (head + tail) as f32 / long.max(1) as f32
}

/// Pairs each checkbox line with the task it was before the edit.
fn pair(old: &[Task], lines: &[TaskLine]) -> Vec<Option<usize>> {
    let mut found: Vec<Option<usize>> = vec![None; lines.len()];
    let mut free: Vec<usize> = (0..old.len()).collect();
    for (slot, line) in found.iter_mut().zip(lines) {
        if let Some(at) = free.iter().position(|o| old[*o].title == line.text) {
            *slot = Some(free.remove(at));
        }
    }
    let mut close: Vec<(f32, usize, usize)> = Vec::new();
    for (l, line) in lines.iter().enumerate().filter(|(l, _)| found[*l].is_none()) {
        close.extend(free.iter().map(|o| (likeness(&old[*o].title, line.text), l, *o)).filter(|(score, ..)| *score >= 0.5));
    }
    close.sort_by(|a, b| b.0.total_cmp(&a.0));
    for (_, l, o) in close {
        if found[l].is_none() && free.contains(&o) {
            found[l] = Some(o);
            free.retain(|x| *x != o);
        }
    }
    let open: Vec<usize> = (0..lines.len()).filter(|l| found[*l].is_none()).collect();
    if open.len() == free.len() {
        for (l, o) in open.into_iter().zip(free) {
            found[l] = Some(o);
        }
    }
    found
}

/// Makes the tasks of a note match its checkbox lines. Dates and priority survive edits. Says if anything changed.
pub(crate) async fn sync(c: &mut SqliteConnection, note_id: &str) -> Result<bool> {
    let note = crate::notes::one(c, note_id).await?;
    let sql = format!("{TASK} WHERE t.note_id = ? AND t.position IS NOT NULL AND t.deleted_at IS NULL ORDER BY t.position, t.id");
    let old: Vec<Task> = sqlx::query_as(sqlx::AssertSqlSafe(sql)).bind(note_id).fetch_all(&mut *c).await?;
    let lines = text::task_lines(&note.content);
    let pairs = pair(&old, &lines);
    let mut changed = false;
    for (task, _) in old.iter().enumerate().filter(|(i, _)| !pairs.contains(&Some(*i))).map(|(i, t)| (t, i)) {
        sqlx::query("UPDATE tasks SET deleted_at = ?, version = version + 1 WHERE id = ?").bind(now()).bind(&task.id).execute(&mut *c).await?;
        crate::search::remove(c, "task", &task.id).await?;
        changed = true;
    }
    for (position, (line, pair)) in lines.iter().zip(pairs).enumerate() {
        let position = position as i64;
        let known = pair.map(|i| &old[i]);
        if known.is_some_and(|t| t.title == line.text && t.completed == line.done && t.position == Some(position)) {
            continue;
        }
        changed = true;
        let id = match known {
            Some(task) => task.id.clone(),
            None => {
                // Undo or cut and paste brings the same task back
                let gone: Option<String> = sqlx::query_scalar("SELECT id FROM tasks WHERE note_id = ? AND title = ? AND deleted_at IS NOT NULL AND position IS NOT NULL ORDER BY deleted_at DESC")
                    .bind(note_id)
                    .bind(line.text)
                    .fetch_optional(&mut *c)
                    .await?;
                match gone {
                    Some(id) => id,
                    None => {
                        let id = uuid::Uuid::new_v4().to_string();
                        sqlx::query("INSERT INTO tasks (id, space_id, note_id, title, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?5)")
                            .bind(&id)
                            .bind(&note.space_id)
                            .bind(note_id)
                            .bind(line.text)
                            .bind(now())
                            .execute(&mut *c)
                            .await?;
                        id
                    }
                }
            }
        };
        sqlx::query(
            "UPDATE tasks SET title = ?2, position = ?3, completed_at = CASE WHEN ?4 THEN COALESCE(completed_at, ?5) END,
             updated_at = ?5, deleted_at = NULL, version = version + 1 WHERE id = ?1",
        )
        .bind(&id)
        .bind(line.text)
        .bind(position)
        .bind(line.done)
        .bind(now())
        .execute(&mut *c)
        .await?;
        crate::search::put(c, "task", &id, &text::plain(line.text), line.text).await?;
    }
    Ok(changed)
}

/// Tasks written in a note leave the search with it when it goes to the trash.
pub(crate) async fn index_note(c: &mut SqliteConnection, note_id: &str, trashed: bool) -> Result<()> {
    let rows: Vec<(String, String)> = sqlx::query_as("SELECT id, title FROM tasks WHERE note_id = ? AND position IS NOT NULL AND deleted_at IS NULL").bind(note_id).fetch_all(&mut *c).await?;
    for (id, title) in rows {
        if trashed {
            crate::search::remove(c, "task", &id).await?;
        } else {
            crate::search::put(c, "task", &id, &text::plain(&title), &title).await?;
        }
    }
    Ok(())
}

pub(crate) async fn insert(c: &mut SqliteConnection, new: &NewTask) -> Result<()> {
    let title = new.title.trim();
    if title.is_empty() {
        return Err(Error::msg("Type a task first."));
    }
    date_ok(&new.due_date)?;
    time_ok(&new.due_time)?;
    sqlx::query(
        "INSERT INTO tasks (id, space_id, note_id, title, priority, due_date, due_time, duration_minutes, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?9)",
    )
    .bind(&new.id)
    .bind(&new.space_id)
    .bind(&new.note_id)
    .bind(title)
    .bind(new.priority.as_deref().unwrap_or("none"))
    .bind(&new.due_date)
    .bind(&new.due_time)
    .bind(new.duration_minutes)
    .bind(now())
    .execute(&mut *c)
    .await?;
    crate::search::put(c, "task", &new.id, &text::plain(title), title).await
}

/// Returns the note when its text had to follow the task.
pub(crate) async fn patch(c: &mut SqliteConnection, id: &str, patch: TaskPatch) -> Result<Option<String>> {
    let old = one(c, id).await?;
    let due_date = patch.due_date.unwrap_or(old.due_date);
    let due_time = patch.due_time.unwrap_or(old.due_time);
    date_ok(&due_date)?;
    time_ok(&due_time)?;
    let written = old.position.is_some();
    let note_id = if written { old.note_id.clone() } else { patch.note_id.unwrap_or(old.note_id.clone()) };
    let title = patch.title.filter(|t| !written && !t.trim().is_empty()).unwrap_or(old.title);
    sqlx::query("UPDATE tasks SET title = ?, priority = ?, due_date = ?, due_time = ?, duration_minutes = ?, note_id = ?, updated_at = ?, version = version + 1 WHERE id = ?")
        .bind(title.trim())
        .bind(patch.priority.unwrap_or(old.priority))
        .bind(due_date)
        .bind(due_time)
        .bind(patch.duration_minutes.unwrap_or(old.duration_minutes))
        .bind(&note_id)
        .bind(now())
        .bind(id)
        .execute(&mut *c)
        .await?;
    crate::search::put(c, "task", id, &text::plain(&title), &title).await?;
    let Some(done) = patch.completed.filter(|done| *done != old.completed) else { return Ok(None) };
    if let (Some(position), Some(note_id)) = (old.position, note_id) {
        let content = crate::notes::one(c, &note_id).await?.content;
        let line = text::task_lines(&content).get(position as usize).map(|t| t.line);
        crate::notes::write(c, &note_id, &text::check_line(&content, line.ok_or(sqlx::Error::RowNotFound)?, done)).await?;
        return Ok(Some(note_id));
    }
    sqlx::query("UPDATE tasks SET completed_at = ? WHERE id = ?").bind(done.then(now)).bind(id).execute(c).await?;
    Ok(None)
}

impl Vault {
    pub async fn tasks(&self) -> Result<Vec<Task>> {
        all(&mut *self.pool.acquire().await?).await
    }

    pub async fn create_task(&self, new: NewTask) -> Result<Changes> {
        let mut c = self.pool.acquire().await?;
        insert(&mut c, &new).await?;
        Ok(Changes { tasks: Some(all(&mut c).await?), ..Default::default() })
    }

    pub async fn update_task(&self, id: &str, change: TaskPatch) -> Result<Changes> {
        let mut tx = self.pool.begin().await?;
        let mut notes = Vec::new();
        if let Some(note) = patch(&mut tx, id, change).await? {
            notes.push(crate::notes::one(&mut tx, &note).await?);
        }
        let changes = Changes { notes, tasks: Some(all(&mut tx).await?), ..Default::default() };
        tx.commit().await?;
        Ok(changes)
    }

    /// Deletes a task that is not written in a note.
    pub async fn delete_task(&self, id: &str) -> Result<Changes> {
        let mut c = self.pool.acquire().await?;
        if one(&mut c, id).await?.position.is_some() {
            return Err(Error::msg("This task is written in a note. Delete its line there."));
        }
        sqlx::query("UPDATE tasks SET deleted_at = ? WHERE id = ?").bind(now()).bind(id).execute(&mut *c).await?;
        crate::search::remove(&mut c, "task", id).await?;
        Ok(Changes { tasks: Some(all(&mut c).await?), ..Default::default() })
    }
}
