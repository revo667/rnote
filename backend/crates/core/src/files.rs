//! Attachments and Markdown files on disk.

use crate::{
    notes,
    tasks, text,
    vault::{Changes, Error, Result, Vault, folders, now, spaces},
};
use base64::{Engine, engine::general_purpose::STANDARD};
use std::{
    collections::{HashMap, HashSet},
    path::{Path, PathBuf},
};

pub(crate) const MAX_ATTACHMENT: usize = 25 * 1024 * 1024;

pub(crate) fn file_name(name: &str) -> String {
    let safe: String = name.chars().map(|c| if matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') || c.is_control() { '-' } else { c }).collect();
    let safe = safe.trim().trim_start_matches('.').to_string();
    if safe.is_empty() { "Untitled".into() } else { safe.chars().take(120).collect() }
}

/// `dir/stem.ext`, or `dir/stem 2.ext`... when an earlier file took it. Upper and lower case count as the same.
fn free_path(taken: &mut HashSet<String>, dir: &Path, stem: &str, ext: &str) -> PathBuf {
    let tail = if ext.is_empty() { String::new() } else { format!(".{ext}") };
    (1..)
        .map(|n| dir.join(if n == 1 { format!("{stem}{tail}") } else { format!("{stem} {n}{tail}") }))
        .find(|p| taken.insert(p.to_string_lossy().to_lowercase()))
        .expect("endless range")
}

impl Vault {
    pub(crate) fn attachment_path(&self, id: &str) -> PathBuf {
        self.dir.join("attachments").join(file_name(id))
    }

    /// Returns the size in bytes.
    pub(crate) fn store_file(&self, id: &str, base64: &str) -> Result<usize> {
        let data = STANDARD.decode(base64).map_err(|_| Error::msg("The attachment could not be read."))?;
        if data.len() > MAX_ATTACHMENT {
            return Err(Error::msg("Attachments can be up to 25 MB."));
        }
        std::fs::write(self.attachment_path(id), &data)?;
        Ok(data.len())
    }

    pub async fn add_attachment(&self, id: &str, note_id: &str, name: &str, base64: &str) -> Result<Changes> {
        let size = self.store_file(id, base64)?;
        let mut c = self.pool.acquire().await?;
        sqlx::query("INSERT INTO attachments VALUES (?, ?, ?, ?, ?)").bind(id).bind(note_id).bind(file_name(name)).bind(size as i64).bind(now()).execute(&mut *c).await?;
        Ok(Changes { notes: vec![notes::one(&mut c, note_id).await?], ..Default::default() })
    }

    pub async fn read_attachment(&self, id: &str) -> Result<String> {
        Ok(STANDARD.encode(std::fs::read(self.attachment_path(id))?))
    }

    /// Copies the attachment out under its own name, so other apps know its type.
    pub async fn open_copy(&self, id: &str, dir: &Path) -> Result<PathBuf> {
        let sql = "SELECT name FROM attachments WHERE id = ?1 UNION ALL SELECT a.value ->> '$.name' FROM roadmap_stages s, json_each(s.attachments) a WHERE a.value ->> '$.id' = ?1 LIMIT 1";
        let name: String = sqlx::query_scalar(sql).bind(id).fetch_one(&self.pool).await?;
        let dir = dir.join(file_name(id));
        std::fs::create_dir_all(&dir)?;
        let path = dir.join(file_name(&name));
        std::fs::copy(self.attachment_path(id), &path)?;
        Ok(path)
    }

    /// Removes a note that is in the trash, with its tasks and attachments.
    pub async fn purge_note(&self, id: &str) -> Result<Changes> {
        let mut tx = self.pool.begin().await?;
        let note = notes::one(&mut tx, id).await?;
        if !note.trashed {
            return Err(Error::msg("Move the note to the trash first."));
        }
        sqlx::query("DELETE FROM tasks WHERE note_id = ? AND position IS NOT NULL").bind(id).execute(&mut *tx).await?;
        sqlx::query("UPDATE tasks SET note_id = NULL WHERE note_id = ?").bind(id).execute(&mut *tx).await?;
        sqlx::query("UPDATE events SET note_id = NULL WHERE note_id = ?").bind(id).execute(&mut *tx).await?;
        sqlx::query("DELETE FROM notes WHERE id = ?").bind(id).execute(&mut *tx).await?;
        let changes = Changes {
            removed: vec![id.into()],
            tasks: Some(tasks::all(&mut tx).await?),
            events: Some(crate::calendar::all(&mut tx).await?),
            ..Default::default()
        };
        tx.commit().await?;
        for file in note.attachments {
            // The note is gone already, a leftover file does no harm
            let _ = std::fs::remove_file(self.attachment_path(&file.id));
        }
        Ok(changes)
    }

    /// Writes every live note to a new folder inside `target`. Returns that folder and the number of notes.
    pub async fn export_markdown(&self, target: &Path) -> Result<(PathBuf, usize)> {
        let mut c = self.pool.acquire().await?;
        let (notes, spaces, folders) = (notes::all(&mut c).await?, spaces(&mut c).await?, folders(&mut c).await?);
        drop(c);
        let stem = format!("rnote {}", chrono::Local::now().format("%Y-%m-%d %H.%M.%S"));
        let root = target.join(stem);
        std::fs::create_dir(&root)?;
        let mut taken = HashSet::new();
        let mut dirs: HashMap<&str, PathBuf> = HashMap::new();
        for space in &spaces {
            dirs.insert(&space.id, free_path(&mut taken, &root, &file_name(&space.name), ""));
        }
        // Parents first; a folder whose parent is missing goes to the space
        let mut left: Vec<_> = folders.iter().collect();
        while !left.is_empty() {
            let ready = |f: &&crate::vault::Folder| f.parent_id.as_deref().is_none_or(|p| dirs.contains_key(p) || !folders.iter().any(|x| x.id == p));
            let (now, later): (Vec<_>, Vec<_>) = left.iter().copied().partition(ready);
            if now.is_empty() {
                break;
            }
            for f in now {
                let parent = f.parent_id.as_deref().and_then(|p| dirs.get(p)).or(dirs.get(f.space_id.as_str())).unwrap_or(&root).clone();
                dirs.insert(&f.id, free_path(&mut taken, &parent, &file_name(&f.name), ""));
            }
            left = later;
        }
        let mut count = 0;
        for note in notes.iter().filter(|n| !n.trashed) {
            let dir = note.folder_id.as_deref().and_then(|f| dirs.get(f)).or(dirs.get(note.space_id.as_str())).unwrap_or(&root);
            std::fs::create_dir_all(dir)?;
            let mut content = note.content.clone();
            for file in &note.attachments {
                let folder = dir.join("attachments");
                std::fs::create_dir_all(&folder)?;
                let name = Path::new(&file.name);
                let part = |p: Option<&std::ffi::OsStr>| p.map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
                let path = free_path(&mut taken, &folder, &part(name.file_stem()), &part(name.extension()));
                std::fs::copy(self.attachment_path(&file.id), &path)?;
                let link = format!("<attachments/{}>", part(path.file_name()));
                content = content.replace(&format!("attachment:{}", file.id), &link);
            }
            std::fs::write(free_path(&mut taken, dir, &file_name(&note.title), "md"), content)?;
            count += 1;
        }
        Ok((root, count))
    }
}

pub(crate) async fn folder_named(c: &mut sqlx::SqliteConnection, space_id: &str, parent_id: Option<&str>, name: &str) -> Result<String> {
    let key = text::title_key(name);
    if let Some(f) = folders(c).await?.into_iter().find(|f| f.space_id == space_id && f.parent_id.as_deref() == parent_id && text::title_key(&f.name) == key) {
        return Ok(f.id);
    }
    let id = uuid::Uuid::new_v4().to_string();
    notes::add_folder(c, &id, space_id, parent_id, name).await?;
    Ok(id)
}
