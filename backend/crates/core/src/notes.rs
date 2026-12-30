use crate::{
    planning::{records, roadmap},
    text,
    vault::{Changes, Error, Result, Vault, folders, now, spaces},
};
use serde::{Deserialize, Serialize};
use sqlx::SqliteConnection;
use std::collections::HashMap;

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Note {
    pub id: String,
    pub space_id: String,
    pub folder_id: Option<String>,
    pub title: String,
    pub content: String,
    pub pinned: bool,
    pub trashed: bool,
    pub daily_date: Option<String>,
    /// The place in the list. None sorts by title.
    pub position: Option<i64>,
    pub created_at: String,
    pub updated_at: String,
    #[sqlx(skip)]
    pub attachments: Vec<Attachment>,
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Attachment {
    pub id: String,
    #[serde(skip)]
    pub note_id: String,
    pub name: String,
    pub size: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewNote {
    pub id: String,
    pub space_id: String,
    pub folder_id: Option<String>,
    pub title: String,
    #[serde(default)]
    pub content: String,
    pub daily_date: Option<String>,
}

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NotePatch {
    pub pinned: Option<bool>,
    pub trashed: Option<bool>,
    /// Moves the note. `folder_id` is read only together with it.
    pub space_id: Option<String>,
    pub folder_id: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Placed {
    Folder { id: String },
    Note { id: String },
}

/// How a space or a folder looks in the list
#[derive(Debug, Default, Deserialize)]
pub struct Look {
    pub icon: Option<String>,
    pub color: Option<String>,
    /// Only folders can choose this
    #[serde(default)]
    pub card: bool,
}

const NOTE: &str = "SELECT id, space_id, folder_id, title, content, pinned, trashed_at IS NOT NULL AS trashed, daily_date, position, created_at, updated_at FROM notes";

async fn with_attachments(c: &mut SqliteConnection, mut notes: Vec<Note>) -> Result<Vec<Note>> {
    let files: Vec<Attachment> = sqlx::query_as("SELECT id, note_id, name, size FROM attachments ORDER BY created_at").fetch_all(c).await?;
    let mut by_note: HashMap<String, Vec<Attachment>> = HashMap::new();
    for file in files {
        by_note.entry(file.note_id.clone()).or_default().push(file);
    }
    for note in &mut notes {
        note.attachments = by_note.remove(&note.id).unwrap_or_default();
    }
    Ok(notes)
}

pub(crate) async fn all(c: &mut SqliteConnection) -> Result<Vec<Note>> {
    let notes = sqlx::query_as(sqlx::AssertSqlSafe(format!("{NOTE} ORDER BY updated_at DESC"))).fetch_all(&mut *c).await?;
    with_attachments(c, notes).await
}

pub(crate) async fn one(c: &mut SqliteConnection, id: &str) -> Result<Note> {
    let mut note: Note = sqlx::query_as(sqlx::AssertSqlSafe(format!("{NOTE} WHERE id = ?"))).bind(id).fetch_one(&mut *c).await?;
    note.attachments = sqlx::query_as("SELECT id, note_id, name, size FROM attachments WHERE note_id = ? ORDER BY created_at").bind(id).fetch_all(c).await?;
    Ok(note)
}

/// `title`, or `title 2`, `title 3`... when another live note has that name.
pub(crate) async fn free_title(c: &mut SqliteConnection, id: &str, title: &str) -> Result<String> {
    let base = text::clean_title(title);
    let mut title = base.clone();
    for n in 2.. {
        let taken: Option<String> = sqlx::query_scalar("SELECT id FROM notes WHERE title_key = ? AND id != ? AND trashed_at IS NULL")
            .bind(text::title_key(&title))
            .bind(id)
            .fetch_optional(&mut *c)
            .await?;
        if taken.is_none() {
            break;
        }
        title = format!("{base} {n}");
    }
    Ok(title)
}

pub(crate) async fn index(c: &mut SqliteConnection, id: &str) -> Result<()> {
    let note = one(c, id).await?;
    sqlx::query("DELETE FROM note_links WHERE source_id = ?").bind(id).execute(&mut *c).await?;
    crate::search::remove(c, "note", id).await?;
    if note.trashed {
        return Ok(());
    }
    for key in text::links(&note.content) {
        sqlx::query("INSERT INTO note_links VALUES (?, ?)").bind(id).bind(key).execute(&mut *c).await?;
    }
    crate::search::put(c, "note", id, &note.title, &note.content).await
}

pub(crate) async fn insert(c: &mut SqliteConnection, new: &NewNote) -> Result<Note> {
    // A daily note in the trash gives its day to the new one
    sqlx::query("UPDATE notes SET daily_date = NULL WHERE daily_date = ? AND trashed_at IS NOT NULL").bind(&new.daily_date).execute(&mut *c).await?;
    let title = free_title(c, &new.id, &new.title).await?;
    sqlx::query("INSERT INTO notes (id, space_id, folder_id, title, title_key, content, daily_date, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)")
        .bind(&new.id)
        .bind(&new.space_id)
        .bind(&new.folder_id)
        .bind(&title)
        .bind(text::title_key(&title))
        .bind(&new.content)
        .bind(&new.daily_date)
        .bind(now())
        .execute(&mut *c)
        .await?;
    index(c, &new.id).await?;
    crate::tasks::sync(c, &new.id).await?;
    one(c, &new.id).await
}

/// Writes the text and brings links, tasks and search in line with it. Says if tasks changed.
pub(crate) async fn write(c: &mut SqliteConnection, id: &str, content: &str) -> Result<bool> {
    let done = sqlx::query("UPDATE notes SET content = ?, updated_at = ?, version = version + 1 WHERE id = ?")
        .bind(content)
        .bind(now())
        .bind(id)
        .execute(&mut *c)
        .await?;
    if done.rows_affected() == 0 {
        return Err(sqlx::Error::RowNotFound.into());
    }
    index(c, id).await?;
    crate::tasks::sync(c, id).await
}

impl Vault {
    pub async fn note(&self, id: &str) -> Result<Note> {
        one(&mut *self.pool.acquire().await?, id).await
    }

    pub async fn create_note(&self, new: NewNote) -> Result<Changes> {
        let mut tx = self.pool.begin().await?;
        let note = insert(&mut tx, &new).await?;
        let tasks = crate::tasks::all(&mut tx).await?;
        tx.commit().await?;
        Ok(Changes { notes: vec![note], tasks: Some(tasks), ..Default::default() })
    }

    /// `rev`: the sync the interface had seen when the edit began
    pub async fn save_note(&self, id: &str, content: &str, rev: Option<i64>) -> Result<Changes> {
        let mut tx = self.pool.begin().await?;
        crate::sync::keep_unseen(&mut tx, "notes", id, rev).await?;
        let tasks = if write(&mut tx, id, content).await? { Some(crate::tasks::all(&mut tx).await?) } else { None };
        let notes = vec![one(&mut tx, id).await?];
        tx.commit().await?;
        Ok(Changes { notes, tasks, ..Default::default() })
    }

    /// Renames a note and rewrites every link that points at it.
    pub async fn rename_note(&self, id: &str, title: &str) -> Result<Changes> {
        let mut tx = self.pool.begin().await?;
        let old = one(&mut tx, id).await?;
        let title = free_title(&mut tx, id, title).await?;
        let (old_key, key) = (text::title_key(&old.title), text::title_key(&title));
        sqlx::query("UPDATE notes SET title = ?, title_key = ?, updated_at = ?, version = version + 1 WHERE id = ?")
            .bind(&title)
            .bind(&key)
            .bind(now())
            .bind(id)
            .execute(&mut *tx)
            .await?;
        let mut changed = vec![id.to_string()];
        if !old.trashed {
            let sources: Vec<String> = sqlx::query_scalar("SELECT source_id FROM note_links WHERE target_key = ?").bind(&old_key).fetch_all(&mut *tx).await?;
            for source in sources {
                let content = text::rename_links(&one(&mut tx, &source).await?.content, &old_key, &title);
                write(&mut tx, &source, &content).await?;
                if source != id {
                    changed.push(source);
                }
            }
        }
        index(&mut tx, id).await?;
        let mut notes = Vec::new();
        for id in changed {
            notes.push(one(&mut tx, &id).await?);
        }
        let tasks = crate::tasks::all(&mut tx).await?;
        tx.commit().await?;
        Ok(Changes { notes, tasks: Some(tasks), ..Default::default() })
    }

    pub async fn update_note(&self, id: &str, patch: NotePatch) -> Result<Changes> {
        let mut tx = self.pool.begin().await?;
        let note = one(&mut tx, id).await?;
        if let Some(pinned) = patch.pinned {
            sqlx::query("UPDATE notes SET pinned = ? WHERE id = ?").bind(pinned).bind(id).execute(&mut *tx).await?;
        }
        if let Some(space) = &patch.space_id {
            sqlx::query("UPDATE notes SET space_id = ?, folder_id = ?, position = NULL WHERE id = ?").bind(space).bind(&patch.folder_id).bind(id).execute(&mut *tx).await?;
            sqlx::query("UPDATE tasks SET space_id = ? WHERE note_id = ? AND position IS NOT NULL").bind(space).bind(id).execute(&mut *tx).await?;
        }
        if let Some(trashed) = patch.trashed {
            // The name may have been taken while the note was in the trash
            let title = if trashed { note.title.clone() } else { free_title(&mut tx, id, &note.title).await? };
            sqlx::query("UPDATE notes SET trashed_at = ?, title = ?, title_key = ? WHERE id = ?")
                .bind(trashed.then(now))
                .bind(&title)
                .bind(text::title_key(&title))
                .bind(id)
                .execute(&mut *tx)
                .await?;
            index(&mut tx, id).await?;
            crate::tasks::index_note(&mut tx, id, trashed).await?;
        }
        let changes = Changes { notes: vec![one(&mut tx, id).await?], tasks: Some(crate::tasks::all(&mut tx).await?), ..Default::default() };
        tx.commit().await?;
        Ok(changes)
    }

    /// Titles of the notes that link to this one
    pub async fn backlinks(&self, id: &str) -> Result<Vec<Note>> {
        let mut c = self.pool.acquire().await?;
        let key = text::title_key(&one(&mut c, id).await?.title);
        let ids: Vec<String> = sqlx::query_scalar("SELECT source_id FROM note_links WHERE target_key = ? AND source_id != ?").bind(key).bind(id).fetch_all(&mut *c).await?;
        let mut notes = Vec::new();
        for id in ids {
            notes.push(one(&mut c, &id).await?);
        }
        Ok(notes)
    }

    pub async fn create_space(&self, id: &str, name: &str, pattern: &str) -> Result<Changes> {
        let mut c = self.pool.acquire().await?;
        sqlx::query("INSERT INTO spaces (id, name, pattern, position) SELECT ?, ?, ?, COALESCE(MAX(position), 0) + 1 FROM spaces").bind(id).bind(name_of(name)?).bind(pattern).execute(&mut *c).await?;
        Ok(Changes { spaces: Some(spaces(&mut c).await?), ..Default::default() })
    }

    pub async fn rename_space(&self, id: &str, name: &str) -> Result<Changes> {
        let mut c = self.pool.acquire().await?;
        sqlx::query("UPDATE spaces SET name = ? WHERE id = ?").bind(name_of(name)?).bind(id).execute(&mut *c).await?;
        Ok(Changes { spaces: Some(spaces(&mut c).await?), ..Default::default() })
    }

    /// Deletes a space. Everything in it moves to the space `into`, folders with their notes.
    pub async fn delete_space(&self, id: &str, into: &str) -> Result<Changes> {
        let mut tx = self.pool.begin().await?;
        if id == into {
            return Err(Error::msg("Choose another space for what is in it."));
        }
        sqlx::query_scalar::<_, String>("SELECT id FROM spaces WHERE id = ?").bind(into).fetch_one(&mut *tx).await?;
        // What lies at the top comes after what is there and keeps its order
        let last: i64 = sqlx::query_scalar(
            "SELECT COALESCE(MAX(position), 0) FROM (SELECT position FROM folders WHERE space_id = ?1 AND parent_id IS NULL UNION ALL SELECT position FROM notes WHERE space_id = ?1 AND folder_id IS NULL)",
        )
        .bind(into)
        .fetch_one(&mut *tx)
        .await?;
        sqlx::query("UPDATE folders SET space_id = ?2, position = position + IIF(parent_id IS NULL, ?3, 0) WHERE space_id = ?1").bind(id).bind(into).bind(last + 1).execute(&mut *tx).await?;
        let ids: Vec<String> = sqlx::query_scalar("UPDATE notes SET space_id = ?2, position = position + IIF(folder_id IS NULL, ?3, 0) WHERE space_id = ?1 RETURNING id")
            .bind(id)
            .bind(into)
            .bind(last + 1)
            .fetch_all(&mut *tx)
            .await?;
        let plans: Vec<String> = sqlx::query_scalar("SELECT id FROM roadmaps WHERE space_id = ?").bind(id).fetch_all(&mut *tx).await?;
        for table in ["tasks", "events", "roadmaps", "roadmap_templates", "plans"] {
            sqlx::query(sqlx::AssertSqlSafe(format!("UPDATE {table} SET space_id = ?2 WHERE space_id = ?1"))).bind(id).bind(into).execute(&mut *tx).await?;
        }
        // Suggestions that wait for an answer name the space in their JSON
        sqlx::query("UPDATE ai_proposals SET payload = REPLACE(payload, json_quote(?1), json_quote(?2)) WHERE status = 'pending'").bind(id).bind(into).execute(&mut *tx).await?;
        sqlx::query("DELETE FROM spaces WHERE id = ?").bind(id).execute(&mut *tx).await?;
        let mut notes = Vec::new();
        for id in ids {
            notes.push(one(&mut tx, &id).await?);
        }
        let mut roadmaps = Vec::new();
        for id in plans {
            roadmaps.push(roadmap::one(&mut tx, &id).await?);
        }
        let changes = Changes {
            notes,
            roadmaps,
            roadmap_templates: Some(roadmap::templates(&mut tx).await?),
            records: records::table(&mut tx, "plans").await?,
            spaces: Some(spaces(&mut tx).await?),
            folders: Some(folders(&mut tx).await?),
            tasks: Some(crate::tasks::all(&mut tx).await?),
            events: Some(crate::calendar::all(&mut tx).await?),
            ..Default::default()
        };
        tx.commit().await?;
        Ok(changes)
    }

    pub async fn style_space(&self, id: &str, look: &Look) -> Result<Changes> {
        let mut c = self.pool.acquire().await?;
        sqlx::query("UPDATE spaces SET icon = ?, color = ? WHERE id = ?").bind(&look.icon).bind(&look.color).bind(id).execute(&mut *c).await?;
        Ok(Changes { spaces: Some(spaces(&mut c).await?), ..Default::default() })
    }

    pub async fn style_folder(&self, id: &str, look: &Look) -> Result<Changes> {
        let mut c = self.pool.acquire().await?;
        sqlx::query("UPDATE folders SET icon = ?, color = ?, card = ? WHERE id = ?").bind(&look.icon).bind(&look.color).bind(look.card).bind(id).execute(&mut *c).await?;
        Ok(Changes { folders: Some(folders(&mut c).await?), ..Default::default() })
    }

    pub async fn create_folder(&self, id: &str, space_id: &str, parent_id: Option<&str>, name: &str) -> Result<Changes> {
        let mut c = self.pool.acquire().await?;
        add_folder(&mut c, id, space_id, parent_id, name_of(name)?).await?;
        Ok(Changes { folders: Some(folders(&mut c).await?), ..Default::default() })
    }

    pub async fn rename_folder(&self, id: &str, name: &str) -> Result<Changes> {
        let mut c = self.pool.acquire().await?;
        sqlx::query("UPDATE folders SET name = ? WHERE id = ?").bind(name_of(name)?).bind(id).execute(&mut *c).await?;
        Ok(Changes { folders: Some(folders(&mut c).await?), ..Default::default() })
    }

    /// Moves a folder with everything in it.
    pub async fn move_folder(&self, id: &str, space_id: &str, parent_id: Option<&str>) -> Result<Changes> {
        const INSIDE: &str = "WITH RECURSIVE inside(id) AS (SELECT ?1 UNION SELECT f.id FROM folders f JOIN inside ON f.parent_id = inside.id)";
        let mut tx = self.pool.begin().await?;
        if let Some(parent) = parent_id {
            let inside: bool = sqlx::query_scalar(sqlx::AssertSqlSafe(format!("{INSIDE} SELECT EXISTS (SELECT 1 FROM inside WHERE id = ?2)"))).bind(id).bind(parent).fetch_one(&mut *tx).await?;
            if inside {
                return Err(Error::msg("A folder cannot be moved into itself."));
            }
            let home: String = sqlx::query_scalar("SELECT space_id FROM folders WHERE id = ?").bind(parent).fetch_one(&mut *tx).await?;
            if home != space_id {
                return Err(Error::msg("That folder is in another space."));
            }
        }
        let old_space: String = sqlx::query_scalar("SELECT space_id FROM folders WHERE id = ?").bind(id).fetch_one(&mut *tx).await?;
        sqlx::query("UPDATE folders SET parent_id = ?2, position = (SELECT COALESCE(MAX(position), 0) + 1 FROM folders WHERE space_id = ?3) WHERE id = ?1")
            .bind(id)
            .bind(parent_id)
            .bind(space_id)
            .execute(&mut *tx)
            .await?;
        let mut notes = Vec::new();
        if old_space != space_id {
            let set = |table: &str, of: &str| sqlx::AssertSqlSafe(format!("{INSIDE} UPDATE {table} SET space_id = ?2 WHERE {of}"));
            sqlx::query(set("folders", "id IN inside")).bind(id).bind(space_id).execute(&mut *tx).await?;
            sqlx::query(set("notes", "folder_id IN inside")).bind(id).bind(space_id).execute(&mut *tx).await?;
            sqlx::query(set("tasks", "position IS NOT NULL AND note_id IN (SELECT id FROM notes WHERE folder_id IN inside)")).bind(id).bind(space_id).execute(&mut *tx).await?;
            let ids: Vec<String> = sqlx::query_scalar(sqlx::AssertSqlSafe(format!("{INSIDE} SELECT id FROM notes WHERE folder_id IN inside"))).bind(id).fetch_all(&mut *tx).await?;
            for id in ids {
                notes.push(one(&mut tx, &id).await?);
            }
        }
        let changes = Changes { notes, folders: Some(folders(&mut tx).await?), tasks: Some(crate::tasks::all(&mut tx).await?), ..Default::default() };
        tx.commit().await?;
        Ok(changes)
    }

    /// Puts folders and notes that lie side by side in this order.
    pub async fn arrange(&self, order: &[Placed]) -> Result<Changes> {
        let mut tx = self.pool.begin().await?;
        let mut notes = Vec::new();
        for (item, position) in order.iter().zip(1i64..) {
            match item {
                Placed::Folder { id } => {
                    sqlx::query("UPDATE folders SET position = ? WHERE id = ?").bind(position).bind(id).execute(&mut *tx).await?;
                }
                Placed::Note { id } => {
                    let done = sqlx::query("UPDATE notes SET position = ?1 WHERE id = ?2 AND position IS NOT ?1").bind(position).bind(id).execute(&mut *tx).await?;
                    if done.rows_affected() > 0 {
                        notes.push(one(&mut tx, id).await?);
                    }
                }
            }
        }
        let changes = Changes { notes, folders: Some(folders(&mut tx).await?), ..Default::default() };
        tx.commit().await?;
        Ok(changes)
    }

    /// Deletes a folder. Its notes move to the top of the space.
    pub async fn delete_folder(&self, id: &str) -> Result<Changes> {
        let mut tx = self.pool.begin().await?;
        let ids: Vec<String> = sqlx::query_scalar("UPDATE notes SET folder_id = NULL, position = NULL WHERE folder_id = ? RETURNING id").bind(id).fetch_all(&mut *tx).await?;
        sqlx::query("UPDATE folders SET parent_id = NULL WHERE parent_id = ?").bind(id).execute(&mut *tx).await?;
        sqlx::query("DELETE FROM folders WHERE id = ?").bind(id).execute(&mut *tx).await?;
        let mut notes = Vec::new();
        for id in ids {
            notes.push(one(&mut tx, &id).await?);
        }
        let changes = Changes { notes, folders: Some(folders(&mut tx).await?), ..Default::default() };
        tx.commit().await?;
        Ok(changes)
    }
}

pub(crate) async fn add_folder(c: &mut SqliteConnection, id: &str, space_id: &str, parent_id: Option<&str>, name: &str) -> Result<()> {
    sqlx::query("INSERT INTO folders (id, space_id, parent_id, name, position) SELECT ?1, ?2, ?3, ?4, COALESCE(MAX(position), 0) + 1 FROM folders WHERE space_id = ?2")
        .bind(id)
        .bind(space_id)
        .bind(parent_id)
        .bind(name)
        .execute(c)
        .await?;
    Ok(())
}

fn name_of(name: &str) -> Result<&str> {
    let name = name.trim();
    if name.is_empty() { Err(Error::msg("Type a name first.")) } else { Ok(name) }
}
