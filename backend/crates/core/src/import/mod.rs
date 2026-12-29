//! Brings notes over from other apps: folders and tags, links between notes, attachments and dates.
//!
//! `read` turns files into a `Batch` without touching the vault. `Vault::import` writes that batch.

mod html;
mod links;
mod read;

pub use read::{apple_notes, read};

use crate::{
    files::{MAX_ATTACHMENT, file_name, folder_named},
    notes::{self, NewNote},
    tasks, text,
    vault::{Changes, Result, Vault, folders, now},
};
use links::Link;
use serde::Deserialize;
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
};
use unicode_normalization::UnicodeNormalization;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Source {
    Obsidian,
    AppleNotes,
    Notion,
    Evernote,
    Bear,
    Keep,
    /// Single Markdown, text or HTML files
    Files,
    /// Any folder of such files
    Folder,
}

/// A file that came inside a note. The text points at it with `media:key`.
#[derive(Debug, Clone)]
pub struct Media {
    pub key: String,
    pub name: String,
    pub data: Vec<u8>,
}

#[derive(Debug, Default)]
struct Doc {
    /// Where the note was, relative to what was chosen. Links between notes use it.
    path: String,
    folder: Vec<String>,
    title: String,
    aliases: Vec<String>,
    tags: Vec<String>,
    body: String,
    created: Option<String>,
    updated: Option<String>,
    pinned: bool,
    media: Vec<Media>,
}

/// Notes that were read and wait to be written
#[derive(Debug, Default)]
pub struct Batch {
    /// The folder of the space that takes everything in
    label: Option<String>,
    docs: Vec<Doc>,
    /// Files that notes can point at, by their path in lower case. Nothing outside of these is ever read.
    files: HashMap<String, PathBuf>,
    left_out: Vec<String>,
    /// Holds an unpacked archive until the batch is done
    _unpacked: Option<read::Unpacked>,
}

impl Batch {
    pub fn is_empty(&self) -> bool {
        self.docs.is_empty() && self.left_out.is_empty()
    }
}

/// macOS may store "ğ" as two characters, while links to the same file have one
fn nfc(text: &str) -> String {
    text.nfc().collect()
}

fn path_key(path: &str) -> String {
    text::title_key(&nfc(path))
}

/// `to` seen from the folder of `from`, without `.` and `..`
fn join(from: &str, to: &str) -> String {
    let mut parts: Vec<&str> = if to.starts_with('/') { Vec::new() } else { from.split('/').collect() };
    parts.pop();
    for part in to.split('/') {
        match part {
            "" | "." => {}
            ".." => drop(parts.pop()),
            _ => parts.push(part),
        }
    }
    parts.join("/")
}

fn base_name(path: &str) -> &str {
    path.rsplit('/').next().unwrap_or(path)
}

fn is_image(name: &str) -> bool {
    let ext = name.rsplit_once('.').map(|(_, e)| e.to_lowercase()).unwrap_or_default();
    matches!(ext.as_str(), "png" | "jpg" | "jpeg" | "gif" | "webp" | "svg" | "bmp" | "avif" | "heic" | "tiff")
}

fn extension_of(mime: &str) -> &str {
    match mime.split(';').next().unwrap_or_default().trim() {
        "image/jpeg" => "jpg",
        "image/svg+xml" => "svg",
        "audio/mpeg" => "mp3",
        "text/plain" => "txt",
        other => other.rsplit('/').next().filter(|e| !e.is_empty() && e.len() < 6 && e.chars().all(|c| c.is_ascii_alphanumeric())).unwrap_or("bin"),
    }
}

/// A Markdown table whose first row is the header
fn table(rows: &[Vec<String>]) -> String {
    let width = rows.iter().map(Vec::len).max().unwrap_or(0);
    if width == 0 {
        return String::new();
    }
    let line = |row: &Vec<String>| {
        let cells: Vec<String> = (0..width).map(|i| row.get(i).map(|c| c.replace(['\n', '\r'], " ").replace('|', "\\|").trim().to_string()).unwrap_or_default()).collect();
        format!("| {} |\n", cells.join(" | "))
    };
    let mut out = line(&rows[0]);
    out.push_str(&format!("|{}\n", " --- |".repeat(width)));
    out.extend(rows[1..].iter().map(line));
    out
}

fn with_tags(body: &str, tags: &[String]) -> String {
    let mut line: Vec<String> = Vec::new();
    for tag in tags {
        let tag = tag.trim().trim_start_matches('#').split_whitespace().collect::<Vec<_>>().join("-");
        let tag: String = tag.chars().filter(|c| c.is_alphanumeric() || matches!(c, '_' | '/' | '-')).collect();
        let tag = format!("#{tag}");
        let written = body.split(|c: char| c.is_whitespace() || c == '(').any(|w| text::fold(w) == text::fold(&tag));
        if tag.chars().any(char::is_alphabetic) && !written && !line.contains(&tag) {
            line.push(tag);
        }
    }
    let body = body.trim_end();
    match (line.is_empty(), body.is_empty()) {
        (true, _) => body.to_string(),
        (_, true) => format!("{}\n", line.join(" ")),
        _ => format!("{body}\n\n{}\n", line.join(" ")),
    }
}

/// Finds the title a note got in the vault from what other notes call it
#[derive(Default)]
struct Titles {
    paths: HashMap<String, String>,
    names: HashMap<String, String>,
}

impl Titles {
    fn add(&mut self, doc: &Doc, title: &str) {
        let path = path_key(&doc.path);
        self.names.entry(base_name(&path).to_string()).or_insert_with(|| title.into());
        self.names.entry(path_key(&doc.title)).or_insert_with(|| title.into());
        self.paths.insert(path, title.into());
    }

    fn find(&self, from: &str, target: &str) -> Option<&String> {
        let bare = target.strip_suffix(".md").unwrap_or(target);
        let bare = [".html", ".csv", ".markdown"].iter().find_map(|e| bare.strip_suffix(e)).unwrap_or(bare);
        let keys = [path_key(&join(from, bare)), path_key(bare.trim_start_matches('/'))];
        keys.iter().find_map(|k| self.paths.get(k)).or_else(|| self.names.get(base_name(&keys[1])))
    }
}

/// The files of one note while its links are rewritten
struct Attached<'a> {
    files: &'a HashMap<String, PathBuf>,
    names: &'a HashMap<&'a str, &'a PathBuf>,
    doc: &'a Doc,
    /// Key of the file, its new id, its name
    used: Vec<(String, String, String)>,
}

impl Attached<'_> {
    /// The text that shows the file, when there is one
    fn link(&mut self, target: &str, label: &str, image: bool) -> Option<String> {
        let (key, name) = if let Some(key) = target.strip_prefix("media:") {
            (target.to_string(), self.doc.media.iter().find(|m| m.key == key)?.name.clone())
        } else {
            let find = |target: &str| {
                let paths = [path_key(&join(&self.doc.path, target)), path_key(target.trim_start_matches('/'))];
                paths.iter().find_map(|p| self.files.get(p)).or_else(|| self.names.get(base_name(&paths[1])).copied())
            };
            // Google Takeout names .jpeg what it saved as .jpg
            let path = find(target).or_else(|| find(&format!("{}.jpg", target.strip_suffix(".jpeg")?)))?;
            (path.to_string_lossy().into_owned(), nfc(&path.file_name()?.to_string_lossy()))
        };
        let id = match self.used.iter().find(|(k, ..)| *k == key) {
            Some((_, id, _)) => id.clone(),
            None => {
                let id = uuid::Uuid::new_v4().to_string();
                self.used.push((key, id.clone(), name.clone()));
                id
            }
        };
        let label = if label.is_empty() { name.replace(['[', ']'], "") } else { label.to_string() };
        Some(format!("{}[{label}](attachment:{id})", if image || is_image(&name) { "!" } else { "" }))
    }

    fn data(&self, key: &str) -> std::io::Result<Vec<u8>> {
        match key.strip_prefix("media:") {
            Some(key) => Ok(self.doc.media.iter().find(|m| m.key == key).map(|m| m.data.clone()).unwrap_or_default()),
            None => {
                if std::fs::metadata(key)?.len() > MAX_ATTACHMENT as u64 {
                    return Err(std::io::Error::other("too large"));
                }
                std::fs::read(key)
            }
        }
    }
}

fn is_url(target: &str) -> bool {
    target.split_once(':').is_some_and(|(scheme, _)| scheme.len() > 1 && scheme.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '+' | '-' | '.')))
}

fn relink(doc: &Doc, own_title: &str, titles: &Titles, attached: &mut Attached) -> String {
    links::rewrite(&doc.body, &mut |link| match link {
        Link::Wiki { target: "", rest } => rest.starts_with('#').then(|| format!("[[{own_title}{rest}]]")),
        Link::Wiki { target, rest } => match titles.find(&doc.path, target) {
            Some(title) => {
                let known = [doc_key(title), doc_key(base_name(target))];
                // An alias or an old name stays readable
                let alias = if known[0] != known[1] && !rest.contains('|') && !title.starts_with(base_name(target)) { format!("|{}", base_name(target)) } else { String::new() };
                Some(format!("[[{title}{rest}{alias}]]"))
            }
            None => attached.link(target, "", false),
        },
        Link::Inline { image, label, target } => {
            if target.starts_with("media:") {
                return attached.link(target, label, image);
            }
            // Links into the app the note came from. The label is the title of the other note.
            if ["evernote:", "applenotes:", "notes:", "bear:"].iter().any(|s| target.starts_with(s)) {
                return titles.names.get(&path_key(label)).map(|t| format!("[[{t}]]"));
            }
            if is_url(target) || target.starts_with('#') {
                return None;
            }
            let path = links::decode(target);
            let found = titles.find(&doc.path, path.split('#').next().unwrap_or(&path)).filter(|_| !image);
            match found {
                Some(title) if label.is_empty() || doc_key(label) == doc_key(title) => Some(format!("[[{title}]]")),
                Some(title) => Some(format!("[[{title}|{}]]", label.replace(['[', ']', '|'], ""))),
                None => attached.link(&path, label, image),
            }
        }
    })
}

fn doc_key(title: &str) -> String {
    text::title_key(&text::clean_title(title))
}

impl Vault {
    /// Writes the notes into the space. Notes an earlier import brought in unchanged are skipped.
    pub async fn import(&self, batch: Batch, space_id: &str) -> Result<Changes> {
        let mut written = Vec::new();
        let done = self.import_all(batch, space_id, &mut written).await;
        if done.is_err() {
            for path in written {
                // Nothing in the vault points at it
                let _ = std::fs::remove_file(path);
            }
        }
        done
    }

    async fn import_all(&self, batch: Batch, space_id: &str, written: &mut Vec<PathBuf>) -> Result<Changes> {
        let mut left_out = batch.left_out.clone();
        let mut tx = self.pool.begin().await?;
        let mut places: HashMap<Vec<String>, Option<String>> = HashMap::from([(Vec::new(), None)]);
        let mut titles = Titles::default();
        let mut fresh = Vec::new();
        // Every note gets its title first, so links can point at notes that come later
        for doc in &batch.docs {
            let parts = (space_id, &batch.label, &doc.folder, &doc.title, &doc.body, &doc.tags);
            let key = format!("{:x}", md5::compute(format!("{parts:?}")));
            let known: Option<String> = sqlx::query_scalar("SELECT title FROM notes WHERE import_key = ? AND trashed_at IS NULL").bind(&key).fetch_optional(&mut *tx).await?;
            if let Some(title) = known {
                titles.add(doc, &title);
                continue;
            }
            let place: Vec<String> = batch.label.iter().chain(&doc.folder).cloned().collect();
            for end in 1..=place.len() {
                if !places.contains_key(&place[..end]) {
                    let parent = places[&place[..end - 1]].clone();
                    let id = folder_named(&mut tx, space_id, parent.as_deref(), &place[end - 1]).await?;
                    places.insert(place[..end].to_vec(), Some(id));
                }
            }
            let new = NewNote { id: uuid::Uuid::new_v4().to_string(), space_id: space_id.into(), folder_id: places[&place].clone(), title: doc.title.clone(), content: String::new(), daily_date: None };
            let note = notes::insert(&mut tx, &new).await?;
            titles.add(doc, &note.title);
            fresh.push((doc, note.id, note.title, key));
        }
        for (doc, _, title, _) in &fresh {
            for alias in &doc.aliases {
                titles.names.entry(path_key(alias)).or_insert_with(|| title.clone());
            }
        }

        // Of two files with one name, the one closer to the top wins
        let mut files: Vec<_> = batch.files.iter().collect();
        files.sort_by_key(|(key, _)| std::cmp::Reverse((key.matches('/').count(), *key)));
        let names: HashMap<&str, &PathBuf> = files.into_iter().map(|(key, path)| (base_name(key), path)).collect();
        let mut added = Vec::new();
        for (doc, id, title, key) in &fresh {
            let mut attached = Attached { files: &batch.files, names: &names, doc, used: Vec::new() };
            let mut body = relink(doc, title, &titles, &mut attached);
            for (file, file_id, name) in &attached.used {
                let data = attached.data(file).ok().filter(|d| d.len() <= MAX_ATTACHMENT);
                let Some(data) = data else {
                    left_out.push(format!("{name} (in {title})"));
                    body = body.replace(&format!("(attachment:{file_id})"), &format!("(<{}>)", name.replace(['<', '>'], "")));
                    continue;
                };
                let path = self.attachment_path(file_id);
                written.push(path.clone());
                std::fs::write(path, &data)?;
                sqlx::query("INSERT INTO attachments VALUES (?, ?, ?, ?, ?)").bind(file_id).bind(id).bind(file_name(name)).bind(data.len() as i64).bind(now()).execute(&mut *tx).await?;
            }
            notes::write(&mut tx, id, &with_tags(&body, &doc.tags)).await?;
            sqlx::query("UPDATE notes SET import_key = ?, pinned = ?, created_at = COALESCE(?, ?, created_at), updated_at = COALESCE(?, updated_at) WHERE id = ?")
                .bind(key)
                .bind(doc.pinned)
                .bind(&doc.created)
                .bind(&doc.updated)
                .bind(&doc.updated)
                .bind(id)
                .execute(&mut *tx)
                .await?;
            added.push(notes::one(&mut tx, id).await?);
        }
        let changes = Changes {
            imported: Some(added.len()),
            skipped: Some(batch.docs.len() - added.len()),
            left_out,
            notes: added,
            folders: Some(folders(&mut tx).await?),
            tasks: Some(tasks::all(&mut tx).await?),
            ..Default::default()
        };
        tx.commit().await?;
        Ok(changes)
    }
}

/// The name of a chosen file or folder
fn name_of(path: &Path) -> String {
    nfc(&path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default())
}
