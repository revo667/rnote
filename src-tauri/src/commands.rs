use rnote_agents::{AgentInfo, Agents, Prompt};
use rnote_core::{
    Changes, Request, Vault,
    import::{self, Source},
};
use serde_json::{Map, Value};
use std::path::PathBuf;
use tauri::{AppHandle, Emitter, State};
use tauri_plugin_dialog::{DialogExt, FileDialogBuilder, FilePath};
use tokio::sync::oneshot;

type Result<T> = std::result::Result<T, String>;
type Dialog = FileDialogBuilder<tauri::Wry>;

fn text(e: impl std::fmt::Display) -> String {
    e.to_string()
}

async fn picked<T: Send + 'static>(open: impl FnOnce(oneshot::Sender<Option<T>>)) -> Option<T> {
    let (send, receive) = oneshot::channel();
    open(send);
    receive.await.ok().flatten()
}

async fn pick_files(dialog: Dialog) -> Vec<PathBuf> {
    let found: Vec<FilePath> = picked(|done| dialog.pick_files(|p| drop(done.send(p)))).await.unwrap_or_default();
    found.into_iter().filter_map(|p| p.into_path().ok()).collect()
}

async fn pick_file(dialog: Dialog) -> Option<PathBuf> {
    picked(|done| dialog.pick_file(|p| drop(done.send(p)))).await?.into_path().ok()
}

async fn pick_folder(dialog: Dialog) -> Option<PathBuf> {
    picked(|done| dialog.pick_folder(|p| drop(done.send(p)))).await?.into_path().ok()
}

async fn save_file(dialog: Dialog) -> Option<PathBuf> {
    picked(|done| dialog.save_file(|p| drop(done.send(p)))).await?.into_path().ok()
}

#[tauri::command]
pub async fn request(vault: State<'_, Vault>, request: Request) -> Result<Value> {
    vault.handle(request).await.map_err(text)
}

#[tauri::command]
pub fn vault_path(app: AppHandle) -> Result<String> {
    use tauri::Manager;
    let dir = app.path().app_data_dir().map_err(text)?;
    Ok(dir.join("vault.sqlite").to_string_lossy().into_owned())
}

/// Asks for the files of that app and brings their notes in. Nothing comes back when cancelled.
#[tauri::command]
pub async fn import_notes(app: AppHandle, vault: State<'_, Vault>, source: Source, space_id: String) -> Result<Option<Changes>> {
    let dialog = app.dialog().file();
    let found = match source {
        Source::AppleNotes => Vec::new(),
        Source::Obsidian => pick_folder(dialog.set_title("Choose your Obsidian vault")).await.into_iter().collect(),
        Source::Folder => pick_folder(dialog.set_title("Choose a folder of notes")).await.into_iter().collect(),
        Source::Notion => pick_files(dialog.set_title("Choose the Notion export").add_filter("Notion export", &["zip"])).await,
        Source::Evernote => pick_files(dialog.set_title("Choose Evernote notebooks").add_filter("Evernote export", &["enex"])).await,
        Source::Bear => pick_files(dialog.set_title("Choose the Bear backup").add_filter("Bear backup", &["bear2bk", "zip"])).await,
        Source::Keep => pick_files(dialog.set_title("Choose the Google Takeout archive").add_filter("Google Takeout", &["zip"])).await,
        Source::Files => pick_files(dialog.set_title("Choose notes").add_filter("Notes", &["md", "markdown", "txt", "html", "htm"])).await,
    };
    if found.is_empty() && source != Source::AppleNotes {
        return Ok(None);
    }
    let batch = tauri::async_runtime::spawn_blocking(move || match source {
        Source::AppleNotes => read_apple_notes(),
        _ => import::read(source, &found).map_err(text),
    });
    vault.import(batch.await.map_err(text)??, &space_id).await.map(Some).map_err(text)
}

/// Apple Notes has no export, so macOS asks it for the notes. The user has to allow that once.
fn read_apple_notes() -> Result<import::Batch> {
    let output = std::process::Command::new("/usr/bin/osascript").args(["-l", "JavaScript", "-e", include_str!("apple_notes.js")]).output().map_err(text)?;
    if output.status.success() {
        return Ok(import::apple_notes(&String::from_utf8_lossy(&output.stdout)));
    }
    let reason = String::from_utf8_lossy(&output.stderr);
    if reason.contains("-1743") {
        return Err("macOS did not let rnote read Apple Notes. Allow it in System Settings → Privacy & Security → Automation, then try again.".into());
    }
    Err(format!("Apple Notes could not be read: {}", reason.trim()))
}

#[tauri::command]
pub async fn export_note(app: AppHandle, vault: State<'_, Vault>, id: String) -> Result<Option<String>> {
    let note = vault.note(&id).await.map_err(text)?;
    let name = format!("{}.md", note.title.replace(['/', ':'], "-"));
    let Some(path) = save_file(app.dialog().file().set_title("Export note").set_file_name(name).add_filter("Markdown", &["md"])).await else { return Ok(None) };
    std::fs::write(&path, note.content).map_err(text)?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

#[tauri::command]
pub async fn export_vault(app: AppHandle, vault: State<'_, Vault>) -> Result<Option<String>> {
    let Some(target) = pick_folder(app.dialog().file().set_title("Choose where the export folder goes")).await else { return Ok(None) };
    let (path, count) = vault.export_markdown(&target).await.map_err(text)?;
    Ok(Some(format!("{count} notes to {}", path.display())))
}

#[tauri::command]
pub async fn import_ics(app: AppHandle, vault: State<'_, Vault>, space_id: String) -> Result<Option<Changes>> {
    let Some(path) = pick_file(app.dialog().file().set_title("Import calendar").add_filter("iCalendar", &["ics"])).await else { return Ok(None) };
    let file = std::fs::read(path).map_err(text)?;
    vault.import_ics(&String::from_utf8_lossy(&file), &space_id).await.map(Some).map_err(text)
}

#[tauri::command]
pub async fn export_ics(app: AppHandle, vault: State<'_, Vault>) -> Result<Option<String>> {
    let file = vault.export_ics().await.map_err(text)?;
    let Some(path) = save_file(app.dialog().file().set_title("Export calendar").set_file_name("rnote.ics").add_filter("iCalendar", &["ics"])).await else { return Ok(None) };
    std::fs::write(&path, file).map_err(text)?;
    Ok(Some(path.to_string_lossy().into_owned()))
}

/// For a backup. `start` is where the dialog opens.
#[tauri::command]
pub async fn choose_folder(app: AppHandle, start: Option<String>) -> Option<String> {
    let mut dialog = app.dialog().file().set_title("Choose where the rnote folder goes");
    if let Some(start) = start {
        dialog = dialog.set_directory(start);
    }
    pick_folder(dialog).await.map(|p| p.to_string_lossy().into_owned())
}

fn open(target: &std::ffi::OsStr) -> Result<()> {
    #[cfg(target_os = "macos")]
    let program = "/usr/bin/open";
    #[cfg(not(target_os = "macos"))]
    let program = "xdg-open";
    std::process::Command::new(program).arg(target).spawn().map(drop).map_err(text)
}

#[tauri::command]
pub async fn open_attachment(vault: State<'_, Vault>, id: String) -> Result<()> {
    let path = vault.open_copy(&id, &std::env::temp_dir().join("rnote")).await.map_err(text)?;
    // Shown in Finder, so an attachment from an imported note never starts by itself
    #[cfg(target_os = "macos")]
    return std::process::Command::new("/usr/bin/open").arg("-R").arg(path).spawn().map(drop).map_err(text);
    #[cfg(not(target_os = "macos"))]
    open(path.parent().unwrap_or(&path).as_os_str())
}

#[tauri::command]
pub fn open_url(url: String) -> Result<()> {
    if !["https://", "http://", "mailto:"].iter().any(|s| url.to_lowercase().starts_with(s)) {
        return Err("Only web and mail links can be opened.".into());
    }
    open(url.as_ref())
}

#[tauri::command]
pub async fn detect_agents(vault: State<'_, Vault>, agents: State<'_, Agents>) -> Result<Vec<AgentInfo>> {
    Ok(agents.detect(&vault).await)
}

/// Lets the user point at a CLI that is not in PATH. Cancelling goes back to PATH.
#[tauri::command]
pub async fn choose_agent(app: AppHandle, vault: State<'_, Vault>, agent: String) -> Result<()> {
    let found = pick_file(app.dialog().file().set_title(format!("Choose the {agent} program"))).await;
    let mut chosen: Map<String, Value> = vault.setting("agentPaths").await.map_err(text)?.and_then(|v| v.as_object().cloned()).unwrap_or_default();
    match found {
        Some(path) => chosen.insert(agent, path.to_string_lossy().into()),
        None => chosen.remove(&agent),
    };
    vault.set_setting("agentPaths", &Value::Object(chosen)).await.map_err(text)
}

#[tauri::command]
pub async fn send_prompt(app: AppHandle, vault: State<'_, Vault>, agents: State<'_, Agents>, prompt: Prompt) -> Result<()> {
    agents.send(&vault, prompt, |update| drop(app.emit("agent", update))).await
}

#[tauri::command]
pub fn stop_prompt(agents: State<'_, Agents>, thread_id: String) {
    agents.stop(&thread_id);
}

#[tauri::command]
pub fn quit(app: AppHandle) {
    app.exit(0);
}
