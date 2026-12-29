//! Reads the files each app exports.

use super::{Batch, Doc, Media, Source, extension_of, html, name_of, nfc, path_key, table};
use crate::vault::{Error, Result};
use base64::{Engine, engine::general_purpose::STANDARD};
use chrono::{DateTime, NaiveDateTime, SecondsFormat, Utc};
use serde::Deserialize;
use std::{
    collections::HashSet,
    fs::File,
    io::{self, Read},
    path::{Path, PathBuf},
};

/// All files of an archive together. A broken or hostile archive must not fill the disk.
const MAX_UNPACKED: u64 = 8 * 1024 * 1024 * 1024;

/// A folder that is removed when the import ends
#[derive(Debug)]
pub struct Unpacked(PathBuf);

impl Drop for Unpacked {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn stamp(time: DateTime<Utc>) -> String {
    time.to_rfc3339_opts(SecondsFormat::Millis, true)
}

fn parse_time(text: &str) -> Option<String> {
    DateTime::parse_from_rfc3339(text).ok().map(|t| stamp(t.to_utc()))
}

/// Reads what the user chose. Takes a while for large exports, so keep it off the async threads.
pub fn read(source: Source, paths: &[PathBuf]) -> Result<Batch> {
    let mut batch = Batch::default();
    match source {
        Source::AppleNotes => return Err(Error::msg("Apple Notes has no files to choose.")),
        Source::Evernote => {
            batch.label = Some("Evernote".into());
            for path in paths {
                evernote(&mut batch, path)?;
            }
        }
        Source::Files => {
            for path in paths {
                let Some(dir) = path.parent() else { continue };
                document(&mut batch, source, path, &name_of(path), false)?;
                // Files next to the note, and one folder down, can be its attachments
                index_near(&mut batch, dir);
            }
        }
        Source::Obsidian | Source::Folder => {
            for path in paths {
                batch.label = Some(name_of(path)).filter(|n| !n.is_empty());
                walk(&mut batch, source, path, "", false)?;
            }
        }
        Source::Notion | Source::Bear | Source::Keep => {
            batch.label = Some(match source { Source::Notion => "Notion", Source::Bear => "Bear", _ => "Google Keep" }.into());
            let dir = std::env::temp_dir().join(format!("rnote-import-{}", uuid::Uuid::new_v4()));
            std::fs::create_dir_all(&dir)?;
            let mut left = MAX_UNPACKED;
            batch._unpacked = Some(Unpacked(dir.clone()));
            for path in paths {
                if path.is_dir() {
                    walk(&mut batch, source, path, "", false)?;
                } else if matches!(extension(path).as_str(), "md" | "markdown" | "txt" | "html" | "htm") {
                    document(&mut batch, source, path, &name_of(path), false)?;
                } else {
                    unzip(File::open(path)?, &dir, &mut left, 0, &mut batch.left_out)?;
                }
            }
            walk(&mut batch, source, &dir, "", true)?;
            drop_shared_folders(&mut batch.docs);
        }
    }
    batch.docs.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(batch)
}

fn extension(path: &Path) -> String {
    path.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default()
}

fn unzip(file: File, dir: &Path, left: &mut u64, depth: usize, left_out: &mut Vec<String>) -> Result<()> {
    let bad = |_| Error::msg("The file is not a zip archive that can be read.");
    let mut zip = zip::ZipArchive::new(file).map_err(bad)?;
    for i in 0..zip.len() {
        let mut entry = match zip.by_index(i) {
            Ok(entry) => entry,
            Err(e) => {
                left_out.push(format!("Item {} of the archive ({e})", i + 1));
                continue;
            }
        };
        // None when the name points outside of the archive
        let Some(name) = entry.enclosed_name() else { continue };
        if entry.is_dir() || entry.is_symlink() || name.starts_with("__MACOSX") {
            continue;
        }
        let path = dir.join(&name);
        let made = path.parent().map_or(Ok(()), std::fs::create_dir_all).and_then(|_| File::create_new(&path));
        let mut out = match made {
            Ok(out) => out,
            Err(_) => {
                left_out.push(name_of(&name));
                continue;
            }
        };
        let size = match io::copy(&mut entry.by_ref().take(*left + 1), &mut out) {
            Ok(size) => size,
            Err(e) if e.kind() == io::ErrorKind::StorageFull => return Err(e.into()),
            Err(_) => {
                drop(out);
                let _ = std::fs::remove_file(&path);
                left_out.push(name_of(&name));
                continue;
            }
        };
        if size > *left {
            return Err(Error::msg("The archive is larger than 8 GB when unpacked."));
        }
        *left -= size;
        // Notion splits large exports into archives inside the archive
        if extension(&path) == "zip" && depth < 2 {
            unzip(File::open(&path)?, path.parent().unwrap_or(dir), left, depth + 1, left_out)?;
            std::fs::remove_file(&path)?;
        }
    }
    Ok(())
}

/// Notes and attachments below `dir`. Hidden folders such as `.obsidian` and `.trash` stay out.
fn walk(batch: &mut Batch, source: Source, dir: &Path, prefix: &str, unpacked: bool) -> Result<()> {
    let mut entries: Vec<_> = std::fs::read_dir(dir)?.collect::<io::Result<_>>()?;
    entries.sort_by_key(|e| e.file_name());
    for entry in entries {
        let name = nfc(&entry.file_name().to_string_lossy());
        let kind = entry.file_type()?;
        if name.starts_with('.') || kind.is_symlink() {
            continue;
        }
        let path = entry.path();
        let rel = format!("{prefix}{name}");
        if kind.is_dir() {
            if extension(&path) == "textbundle" {
                bundle(batch, &path, &rel)?;
            }
            let inside = format!("{rel}/");
            // The text of a bundle is not a note of its own, its other files are attachments
            let done = if extension(&path) == "textbundle" { index_all(batch, &path, &inside) } else { walk(batch, source, &path, &inside, unpacked) };
            if done.is_err() {
                batch.left_out.push(rel);
            }
        } else if !document(batch, source, &path, &rel, unpacked)? {
            if matches!(extension(&path).as_str(), "canvas" | "base" | "textpack") {
                batch.left_out.push(rel.clone());
            }
            batch.files.insert(path_key(&rel), path);
        }
    }
    Ok(())
}

fn index_all(batch: &mut Batch, dir: &Path, prefix: &str) -> Result<()> {
    for entry in std::fs::read_dir(dir)? {
        let entry = entry?;
        let rel = format!("{prefix}{}", entry.file_name().to_string_lossy());
        let kind = entry.file_type()?;
        if kind.is_dir() {
            index_all(batch, &entry.path(), &format!("{rel}/"))?;
        } else if kind.is_file() {
            batch.files.insert(path_key(&rel), entry.path());
        }
    }
    Ok(())
}

/// Problems are ignored: the note itself is already read
fn index_near(batch: &mut Batch, dir: &Path) {
    let files = |dir: &Path| std::fs::read_dir(dir).into_iter().flatten().flatten().filter_map(|e| Some((nfc(&e.file_name().to_string_lossy()), e.file_type().ok()?, e.path()))).collect::<Vec<_>>();
    for (name, kind, path) in files(dir).into_iter().filter(|(name, ..)| !name.starts_with('.')) {
        if kind.is_file() {
            // Another note is a note that was not chosen, not an attachment
            if !matches!(extension(&path).as_str(), "md" | "markdown") {
                batch.files.insert(path_key(&name), path);
            }
        } else if kind.is_dir() {
            for (inner, _, path) in files(&path).into_iter().filter(|(_, kind, _)| kind.is_file()) {
                batch.files.insert(path_key(&format!("{name}/{inner}")), path);
            }
        }
    }
}

/// Reads the file if this source keeps notes in such files
fn document(batch: &mut Batch, source: Source, path: &Path, rel: &str, unpacked: bool) -> Result<bool> {
    let ext = extension(path);
    let wanted = match source {
        Source::Obsidian => ext == "md",
        Source::Keep => ext == "json",
        Source::Notion => matches!(ext.as_str(), "md" | "html" | "csv"),
        _ => matches!(ext.as_str(), "md" | "markdown" | "txt" | "html" | "htm"),
    };
    if !wanted {
        return Ok(false);
    }
    // Notion writes the shown rows and, beside them, all rows of a database
    let file = name_of(path);
    if ext == "csv" && !file.ends_with("_all.csv") && path.with_file_name(file.replace(".csv", "_all.csv")).exists() {
        return Ok(true);
    }
    let Ok(bytes) = std::fs::read(path) else {
        batch.left_out.push(rel.into());
        return Ok(true);
    };
    let text = String::from_utf8_lossy(&bytes).trim_start_matches('\u{feff}').replace("\r\n", "\n");
    if ext == "json" {
        return Ok(keep(batch, &text, rel));
    }
    let (parent, name) = rel.rsplit_once('/').unwrap_or(("", rel));
    let stem = name.rsplit_once('.').map_or(name, |(s, _)| s);
    let mut doc = Doc {
        path: format!("{}{}{stem}", parent, if parent.is_empty() { "" } else { "/" }),
        folder: parent.split('/').filter(|p| !p.is_empty()).map(|p| without_id(p).to_string()).collect(),
        title: without_id(stem.strip_suffix("_all").filter(|_| ext == "csv").unwrap_or(stem)).to_string(),
        ..Default::default()
    };
    doc.path = doc.path.strip_suffix("_all").filter(|_| ext == "csv").map(String::from).unwrap_or(doc.path);
    // An unpacked file only knows when it was unpacked
    if !unpacked && let Ok(meta) = path.metadata() {
        doc.updated = meta.modified().ok().map(|t| stamp(t.into()));
        doc.created = meta.created().ok().map(|t| stamp(t.into())).min(doc.updated.clone());
    }
    match ext.as_str() {
        "csv" => {
            let mut reader = csv::ReaderBuilder::new().has_headers(false).flexible(true).from_reader(text.as_bytes());
            let rows: Vec<Vec<String>> = reader.records().flatten().map(|r| r.iter().map(String::from).collect()).collect();
            doc.body = table(&rows);
        }
        "html" | "htm" => {
            // Notion lists all pages in index.html
            if source == Source::Notion && name == "index.html" {
                return Ok(true);
            }
            (doc.body, doc.media) = html::to_markdown(&text);
            doc.title = html::title(&text).unwrap_or(doc.title);
            take_heading(&mut doc);
        }
        _ => {
            doc.body = text;
            front_matter(&mut doc);
            if source == Source::Notion {
                // The file name is cut short, the heading is not
                if let Some(heading) = doc.body.trim_start().strip_prefix("# ").and_then(|b| b.lines().next()).filter(|h| !h.trim().is_empty()) {
                    doc.title = heading.trim().to_string();
                }
                take_heading(&mut doc);
            }
        }
    }
    batch.docs.push(doc);
    Ok(true)
}

/// Drops the id Notion puts behind each name
fn without_id(name: &str) -> &str {
    match name.rsplit_once(' ') {
        Some((title, id)) if id.len() == 32 && id.bytes().all(|b| b.is_ascii_hexdigit()) => title,
        _ => name,
    }
}

/// Removes a first line that only repeats the title
fn take_heading(doc: &mut Doc) {
    let body = doc.body.trim_start();
    let (first, rest) = body.split_once('\n').unwrap_or((body, ""));
    let bare = |s: &str| s.trim_start_matches('#').replace(['*', '`', '~'], "").split_whitespace().collect::<Vec<_>>().join(" ");
    if bare(first) == bare(&doc.title) {
        doc.body = rest.trim_start_matches('\n').to_string();
    }
}

/// Takes tags and aliases out of the properties at the top. Other properties move to a code block at the end.
fn front_matter(doc: &mut Doc) {
    let Some(rest) = doc.body.strip_prefix("---\n") else { return };
    let Some(end) = rest.starts_with("---").then_some(0).or_else(|| rest.find("\n---").map(|at| at + 1)) else { return };
    let after = &rest[end + 3..];
    if !after.trim_start_matches([' ', '\t', '-']).starts_with('\n') && !after.trim().is_empty() {
        return;
    }
    let head = &rest[..end];
    // Two rules around plain text are not properties
    if !head.lines().all(|l| l.trim().is_empty() || l.starts_with([' ', '\t', '-', '#']) || l.contains(':')) {
        return;
    }
    let mut kept: Vec<&str> = Vec::new();
    let mut list: Option<bool> = None;
    let clean = |v: &str| v.trim().trim_matches(['"', '\'']).trim().to_string();
    for line in head.lines() {
        if line.starts_with([' ', '\t', '-']) || line.trim().is_empty() {
            let item = clean(line.trim_start().trim_start_matches('-'));
            match list {
                Some(_) if item.is_empty() => {}
                Some(true) => doc.tags.push(item),
                Some(false) => doc.aliases.push(item),
                None => kept.push(line),
            }
            continue;
        }
        let (key, value) = line.split_once(':').unwrap_or((line, ""));
        list = match key.trim().to_lowercase().as_str() {
            "tags" | "tag" => Some(true),
            "aliases" | "alias" => Some(false),
            _ => None,
        };
        let Some(tags) = list else {
            kept.push(line);
            continue;
        };
        let items = value.trim().trim_matches(['[', ']']).split(',').map(clean).filter(|v| !v.is_empty());
        if tags {
            doc.tags.extend(items.flat_map(|v| v.split_whitespace().map(String::from).collect::<Vec<_>>()));
        } else {
            doc.aliases.extend(items);
        }
    }
    let kept = kept.join("\n");
    let mut body = after.trim_start_matches([' ', '\t', '-']).trim_start_matches('\n').to_string();
    if !kept.trim().is_empty() {
        body = format!("{}\n\n```yaml\n{}\n```\n", body.trim_end(), kept.trim_matches('\n'));
    }
    doc.body = body;
}

/// Leaves out folders that only wrap everything, like `Takeout/Keep`
fn drop_shared_folders(docs: &mut [Doc]) {
    while let Some(first) = docs.first().and_then(|d| d.folder.first()).cloned() {
        if !docs.iter().all(|d| d.folder.first() == Some(&first)) {
            break;
        }
        docs.iter_mut().for_each(|d| drop(d.folder.remove(0)));
    }
}

/// A TextBundle: a folder with `text.md`, `info.json` and `assets`. Bear backups consist of these.
fn bundle(batch: &mut Batch, path: &Path, rel: &str) -> Result<()> {
    let text = ["text.md", "text.markdown", "text.txt"].iter().find_map(|n| std::fs::read_to_string(path.join(n)).ok());
    let Some(text) = text else {
        batch.left_out.push(rel.into());
        return Ok(());
    };
    let info: serde_json::Value = std::fs::read(path.join("info.json")).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    let bear = &info["net.shinyfrog.bear"];
    let on = |key: &str| bear[key].as_bool().unwrap_or(false) || bear[key].as_i64() == Some(1);
    if on("trashed") {
        return Ok(());
    }
    let name = name_of(path);
    let stem = name.rsplit_once('.').map_or(name.as_str(), |(s, _)| s);
    let heading = text.lines().find(|l| !l.trim().is_empty()).and_then(|l| l.strip_prefix("# ")).map(|l| l.trim().to_string());
    let mut doc = Doc {
        // Links inside are relative to the bundle
        path: format!("{rel}/{stem}"),
        folder: rel.split('/').rev().skip(1).map(String::from).collect::<Vec<_>>().into_iter().rev().collect(),
        title: heading.filter(|h| !h.is_empty()).unwrap_or_else(|| stem.to_string()),
        body: text.replace("\r\n", "\n"),
        created: bear["creationDate"].as_str().and_then(parse_time),
        updated: bear["modificationDate"].as_str().and_then(parse_time),
        pinned: on("pinned"),
        ..Default::default()
    };
    take_heading(&mut doc);
    batch.docs.push(doc);
    Ok(())
}

/// A note of a Google Takeout. Says if the file was one.
fn keep(batch: &mut Batch, text: &str, rel: &str) -> bool {
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Item {
        #[serde(default)]
        text: String,
        #[serde(default)]
        is_checked: bool,
    }
    #[derive(Deserialize)]
    struct Label {
        name: String,
    }
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Attachment {
        file_path: String,
    }
    #[derive(Deserialize)]
    struct Annotation {
        url: Option<String>,
    }
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Keep {
        #[serde(default)]
        title: String,
        #[serde(default)]
        text_content: String,
        #[serde(default)]
        list_content: Vec<Item>,
        #[serde(default)]
        labels: Vec<Label>,
        #[serde(default)]
        attachments: Vec<Attachment>,
        #[serde(default)]
        annotations: Vec<Annotation>,
        #[serde(default)]
        is_trashed: bool,
        #[serde(default)]
        is_pinned: bool,
        created_timestamp_usec: Option<i64>,
        user_edited_timestamp_usec: i64,
    }
    let Ok(note) = serde_json::from_str::<Keep>(text) else { return false };
    if note.is_trashed {
        return true;
    }
    let mut body = note.text_content.trim_end().to_string();
    for item in &note.list_content {
        body.push_str(&format!("\n- [{}] {}", if item.is_checked { "x" } else { " " }, item.text.replace('\n', " ")));
    }
    for url in note.annotations.iter().filter_map(|a| a.url.as_ref()).filter(|u| !note.text_content.contains(u.as_str())) {
        body.push_str(&format!("\n\n{url}"));
    }
    for file in &note.attachments {
        body.push_str(&format!("\n\n[](<{}>)", file.file_path));
    }
    let first = note.text_content.lines().chain(note.list_content.iter().map(|i| i.text.as_str())).find(|l| !l.trim().is_empty()).unwrap_or("Untitled");
    let title = if note.title.trim().is_empty() { first.chars().take(60).collect() } else { note.title };
    let time = |usec: i64| DateTime::from_timestamp_micros(usec).map(stamp);
    batch.docs.push(Doc {
        path: rel.strip_suffix(".json").unwrap_or(rel).into(),
        title,
        body: body.trim_start_matches('\n').into(),
        tags: note.labels.into_iter().map(|l| l.name).collect(),
        created: note.created_timestamp_usec.and_then(time),
        updated: time(note.user_edited_timestamp_usec),
        pinned: note.is_pinned,
        ..Default::default()
    });
    true
}

/// An `.enex` file holds one notebook.
fn evernote(batch: &mut Batch, path: &Path) -> Result<()> {
    let name = name_of(path);
    let stem = name.rsplit_once('.').map_or(name.as_str(), |(s, _)| s).to_string();
    let xml = String::from_utf8_lossy(&std::fs::read(path)?).into_owned();
    let options = roxmltree::ParsingOptions { allow_dtd: true, ..Default::default() };
    let tree = roxmltree::Document::parse_with_options(&xml, options).map_err(|_| Error::msg(format!("{name} is not an Evernote export that can be read.")))?;
    let time = |text: &str| NaiveDateTime::parse_from_str(text.trim(), "%Y%m%dT%H%M%SZ").ok().map(|t| stamp(t.and_utc()));
    for (i, note) in tree.root_element().children().filter(|n| n.has_tag_name("note")).enumerate() {
        let all = |tag: &'static str| note.children().filter(move |n| n.has_tag_name(tag));
        let value = |tag: &'static str| all(tag).find_map(|n| n.text()).unwrap_or_default().trim();
        let mut media: Vec<Media> = Vec::new();
        for file in all("resource") {
            let part = |tag: &str| file.descendants().find(|n| n.has_tag_name(tag)).and_then(|n| n.text()).unwrap_or_default().trim();
            let data: String = part("data").chars().filter(|c| !c.is_whitespace()).collect();
            let title = if value("title").is_empty() { "Untitled" } else { value("title") };
            let Ok(data) = STANDARD.decode(data) else {
                batch.left_out.push(format!("An attachment of {title}"));
                continue;
            };
            let name = Some(part("file-name")).filter(|n| !n.is_empty()).map(String::from).unwrap_or_else(|| format!("attachment-{}.{}", media.len() + 1, extension_of(part("mime"))));
            media.push(Media { key: format!("{:x}", md5::compute(&data)), name, data });
        }
        let (mut body, inline) = html::to_markdown(value("content"));
        for task in all("task") {
            let part = |tag: &str| task.children().find(|n| n.has_tag_name(tag)).and_then(|n| n.text()).unwrap_or_default().trim();
            body.push_str(&format!("\n- [{}] {}", if part("taskStatus") == "completed" { "x" } else { " " }, part("title")));
        }
        media.extend(inline);
        batch.docs.push(Doc {
            path: format!("{stem}/{i:06}"),
            folder: vec![stem.clone()],
            title: nfc(value("title")),
            tags: all("tag").filter_map(|n| n.text()).map(nfc).collect(),
            body: body.trim_start_matches('\n').into(),
            created: time(value("created")),
            updated: time(value("updated")).or_else(|| time(value("created"))),
            media,
            ..Default::default()
        });
    }
    Ok(())
}

/// Reads what `src-tauri/src/apple_notes.js` prints: one note as JSON on each line.
pub fn apple_notes(output: &str) -> Batch {
    #[derive(Deserialize)]
    struct Note {
        id: String,
        name: String,
        folder: Vec<String>,
        created: Option<String>,
        modified: Option<String>,
        /// Missing when the note is locked or could not be read
        body: Option<String>,
    }
    let mut batch = Batch { label: Some("Apple Notes".into()), ..Default::default() };
    let notes: Vec<Note> = output.lines().filter_map(|l| serde_json::from_str(l).ok()).collect();
    let accounts: HashSet<_> = notes.iter().filter_map(|n| n.folder.first().cloned()).collect();
    for note in notes {
        let Some(body) = note.body else {
            batch.left_out.push(note.name);
            continue;
        };
        let (body, media) = html::to_markdown(&body);
        let mut doc = Doc {
            path: note.id.replace('/', "-"),
            // The account matters only when there are several
            folder: note.folder.into_iter().skip(usize::from(accounts.len() < 2)).map(|f| nfc(&f)).collect(),
            title: nfc(&note.name),
            body,
            media,
            created: note.created.as_deref().and_then(parse_time),
            updated: note.modified.as_deref().and_then(parse_time),
            ..Default::default()
        };
        take_heading(&mut doc);
        batch.docs.push(doc);
    }
    batch
}
