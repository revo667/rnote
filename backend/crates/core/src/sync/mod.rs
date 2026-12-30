//! Backups and sync through a folder that iCloud Drive, Google Drive, Proton Drive or anything else carries along.
//!
//! The vault itself never lies in that folder. What goes there are snapshots (whole backups) and, for two-way
//! sync, small files with changes. Each device writes only files of its own, so two of them never write the same one.
//!
//! ```text
//! rnote/manifest.json            what this is, and the locked key of an encrypted folder
//! rnote/changes/<device>/<n>.rnc changes of one device
//! rnote/snapshots/<time>-<device>.rnb
//! rnote/attachments/<id>
//! rnote/devices/<device>.json
//! ```

mod changes;
mod conflicts;
mod folder;
mod items;
pub mod providers;
mod restore;
mod snapshot;

pub use conflicts::{Choice, Conflict};
pub(crate) use conflicts::keep_unseen;
pub use providers::Provider;
pub use restore::Backup;

use crate::vault::{Changes, Error, Result, Vault, now};
use changes::Entry;
use folder::{Key, Manifest};
use items::Schema;
use serde::{Deserialize, Serialize};
use sqlx::{AssertSqlSafe, SqliteConnection, types::Json};
use std::{
    collections::{BTreeMap, HashMap, HashSet},
    path::{Path, PathBuf},
    sync::Mutex,
};
use uuid::Uuid;

const MINUTE: i64 = 60_000;
const DAY: i64 = 24 * 60 * MINUTE;
/// Changes go out this long after the last one, so a word being typed is not sent letter by letter
const PAUSE: i64 = 3_000;
/// Someone who never stops typing still gets a backup this often
const LONGEST: i64 = MINUTE;
/// How often instant sync looks for changes of other devices
const LOOK: i64 = 20_000;
/// Files with changes of this device before they are put together
const MANY: usize = 60;

/// Items of a new vault, and how to see that nobody touched them. They count as known everywhere.
const SEEDS: [(&str, &str, &str); 3] = [
    ("spaces", "space-personal", "name = 'Personal' AND pattern = 'orbit' AND icon IS NULL AND color IS NULL"),
    ("spaces", "space-work", "name = 'Work' AND pattern = 'grid' AND icon IS NULL AND color IS NULL"),
    ("folders", "folder-daily", "name = 'Daily notes' AND space_id = 'space-personal' AND parent_id IS NULL AND icon IS NULL AND color IS NULL"),
];

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Contents {
    pub notes: bool,
    pub tasks: bool,
    pub calendar: bool,
    pub planning: bool,
    pub attachments: bool,
    pub preferences: bool,
    pub ai: bool,
}

impl Contents {
    const ALL: Self = Self { notes: true, tasks: true, calendar: true, planning: true, attachments: true, preferences: true, ai: true };
}

impl Default for Contents {
    fn default() -> Self {
        Self { preferences: false, ai: false, ..Self::ALL }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Config {
    /// Whether anything runs by itself
    pub auto: bool,
    pub contents: Contents,
    /// Nothing means every space, also new ones
    pub spaces: Option<Vec<String>>,
    pub device_name: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, sqlx::Type)]
#[serde(rename_all = "camelCase")]
#[sqlx(rename_all = "lowercase")]
pub enum Mode {
    Backup,
    Sync,
    Manual,
}

#[derive(Debug, Clone, Deserialize)]
pub struct Schedule {
    pub mode: Mode,
    /// Minutes. 0 is soon after every change, -1 only when asked.
    pub frequency: i64,
}

#[derive(Debug, Deserialize)]
pub struct NewTarget {
    pub provider: String,
    pub path: String,
    #[serde(flatten)]
    pub schedule: Schedule,
    pub password: Option<String>,
}

#[derive(Debug, Clone, sqlx::FromRow)]
struct Target {
    id: String,
    provider: String,
    path: String,
    mode: Mode,
    frequency: i64,
    #[sqlx(json)]
    manifest: Manifest,
    last_try: i64,
    last_success: i64,
    last_snapshot: i64,
    failures: i64,
    error: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TargetState {
    id: String,
    provider: String,
    path: String,
    mode: Mode,
    frequency: i64,
    encrypted: bool,
    /// The password has to be typed before anything can run
    locked: bool,
    running: bool,
    /// Milliseconds since 1970, 0 for never
    last_success: i64,
    pending: i64,
    /// Files the provider has not delivered completely
    unread: usize,
    error: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncState {
    config: Config,
    targets: Vec<TargetState>,
    conflicts: Vec<Conflict>,
    providers: Vec<Provider>,
}

/// Remembers the keys of encrypted folders, on a Mac in the Keychain.
pub trait KeyStore: Send + Sync {
    fn get(&self, target: &str) -> Option<[u8; 32]>;
    fn set(&self, target: &str, key: &[u8; 32]) -> std::result::Result<(), String>;
    fn remove(&self, target: &str);
}

/// Forgets every key when the app quits.
pub struct NoKeys;

impl KeyStore for NoKeys {
    fn get(&self, _: &str) -> Option<[u8; 32]> {
        None
    }
    fn set(&self, _: &str, _: &[u8; 32]) -> std::result::Result<(), String> {
        Ok(())
    }
    fn remove(&self, _: &str) {}
}

/// What sync keeps in memory
pub struct Live {
    keys: Box<dyn KeyStore>,
    unlocked: Mutex<HashMap<String, Option<Key>>>,
    /// Held by whoever works on a folder or replaces the contents of the vault
    turn: tokio::sync::Mutex<()>,
    running: Mutex<Option<String>>,
    unread: Mutex<HashMap<String, usize>>,
}

impl Live {
    pub(crate) fn new(keys: Box<dyn KeyStore>) -> Self {
        Self { keys, unlocked: Mutex::default(), turn: tokio::sync::Mutex::default(), running: Mutex::default(), unread: Mutex::default() }
    }

    fn key(&self, target: &str) -> Option<Key> {
        *self.unlocked.lock().expect("no holder panics").entry(target.into()).or_insert_with(|| self.keys.get(target))
    }

    fn remember(&self, target: &str, key: Key) -> Result<()> {
        self.unlocked.lock().expect("no holder panics").insert(target.into(), Some(key));
        self.keys.set(target, &key).map_err(|e| Error::msg(format!("The key could not be kept in the Keychain: {e}")))
    }
}

fn millis() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

/// Runs file work away from the threads that answer the interface.
async fn off<T: Send + 'static>(work: impl FnOnce() -> Result<T> + Send + 'static) -> Result<T> {
    tokio::task::spawn_blocking(work).await.map_err(|e| Error::msg(e.to_string()))?
}

/// Notes every change of an item, whatever part of the app makes it.
pub(crate) async fn watch(c: &mut SqliteConnection) -> Result<()> {
    for (table, _) in items::tables() {
        let key = if table == "settings" { "key" } else { "id" };
        for (name, event, row, deleted) in [("added", "INSERT", "NEW", 0), ("changed", "UPDATE", "NEW", 0), ("deleted", "DELETE", "OLD", 1)] {
            let only = if table == "settings" { format!(" AND {row}.key IN ('{}')", items::SETTINGS.join("', '")) } else { String::new() };
            let sql = format!(
                "CREATE TRIGGER IF NOT EXISTS sync_{table}_{name} AFTER {event} ON {table}
                 WHEN NOT EXISTS (SELECT 1 FROM sync_state WHERE key = 'applying'){only}
                 BEGIN
                   INSERT INTO sync_rows (tbl, id, dirty, deleted, changed_at) VALUES ('{table}', {row}.{key}, 1, {deleted}, CAST(unixepoch('subsec') * 1000 AS INTEGER))
                   ON CONFLICT(tbl, id) DO UPDATE SET dirty = 1, skipped = 0, deleted = excluded.deleted, changed_at = excluded.changed_at;
                 END"
            );
            sqlx::query(AssertSqlSafe(sql)).execute(&mut *c).await?;
        }
    }
    Ok(())
}

async fn get<T: serde::de::DeserializeOwned>(c: &mut SqliteConnection, key: &str) -> Result<Option<T>> {
    let text: Option<String> = sqlx::query_scalar("SELECT value FROM sync_state WHERE key = ?").bind(key).fetch_optional(c).await?;
    Ok(text.and_then(|t| serde_json::from_str(&t).ok()))
}

async fn set(c: &mut SqliteConnection, key: &str, value: &impl Serialize) -> Result<()> {
    let text = serde_json::to_string(value).map_err(|e| Error::msg(e.to_string()))?;
    sqlx::query("INSERT OR REPLACE INTO sync_state VALUES (?, ?)").bind(key).bind(text).execute(c).await?;
    Ok(())
}

pub(crate) async fn rev(c: &mut SqliteConnection) -> Result<i64> {
    Ok(get(c, "rev").await?.unwrap_or(0))
}

async fn config(c: &mut SqliteConnection) -> Result<Config> {
    let mut found: Config = get(c, "config").await?.unwrap_or_default();
    if found.device_name.is_empty() {
        found.device_name = computer_name().into();
    }
    Ok(found)
}

fn computer_name() -> &'static str {
    static NAME: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    NAME.get_or_init(|| {
        let found = std::process::Command::new("/usr/sbin/scutil").args(["--get", "ComputerName"]).output().ok();
        found.map(|o| String::from_utf8_lossy(&o.stdout).trim().to_string()).filter(|n| !n.is_empty()).unwrap_or("Mac".into())
    })
}

async fn device_id(c: &mut SqliteConnection) -> Result<String> {
    if let Some(id) = get(c, "device").await? {
        return Ok(id);
    }
    let id = Uuid::new_v4().to_string();
    set(c, "device", &id).await?;
    Ok(id)
}

async fn targets(c: &mut SqliteConnection) -> Result<Vec<Target>> {
    Ok(sqlx::query_as("SELECT * FROM sync_targets ORDER BY position").fetch_all(c).await?)
}

/// The tables of the chosen contents, for SQL
fn chosen(contents: &Contents) -> String {
    items::tables().filter(|(_, group)| contents.has(*group)).map(|(t, _)| format!("'{t}'")).collect::<Vec<_>>().join(", ")
}

async fn changed_since(c: &mut SqliteConnection, contents: &Contents, since: i64) -> Result<(i64, i64)> {
    let sql = format!("SELECT COUNT(*), COALESCE(MAX(changed_at), 0) FROM sync_rows WHERE changed_at > ? AND tbl IN ({})", chosen(contents));
    Ok(sqlx::query_as(AssertSqlSafe(sql)).bind(since).fetch_one(c).await?)
}

/// Changes the folder lacks, and when the last one was made
async fn pending(c: &mut SqliteConnection, config: &Config, target: &Target) -> Result<(i64, i64)> {
    if target.mode != Mode::Sync {
        return changed_since(c, &config.contents, target.last_snapshot).await;
    }
    let sql = format!(
        "SELECT COUNT(*) + (SELECT COALESCE(SUM(json_array_length(body)), 0) FROM sync_outbox), COALESCE(MAX(changed_at), 0) FROM sync_rows WHERE (dirty OR queued) AND NOT skipped AND tbl IN ({})",
        chosen(&config.contents)
    );
    Ok(sqlx::query_as(AssertSqlSafe(sql)).fetch_one(c).await?)
}

/// Everything already in the vault goes to a new sync folder.
async fn enrol(c: &mut SqliteConnection) -> Result<()> {
    for sql in ["DELETE FROM sync_outbox", "DELETE FROM sync_files", "DELETE FROM sync_waiting", "UPDATE sync_rows SET queued = vv != '{}', skipped = 0"] {
        sqlx::query(sql).execute(&mut *c).await?;
    }
    for (table, id, untouched) in SEEDS {
        let row: Option<bool> = sqlx::query_scalar(AssertSqlSafe(format!("SELECT {untouched} FROM {table} WHERE id = ?"))).bind(id).fetch_optional(&mut *c).await?;
        if row != Some(false) {
            sqlx::query("INSERT INTO sync_rows (tbl, id, deleted) VALUES (?1, ?2, ?3) ON CONFLICT(tbl, id) DO UPDATE SET dirty = 0, deleted = ?3 WHERE vv = '{}'")
                .bind(table)
                .bind(id)
                .bind(row.is_none())
                .execute(&mut *c)
                .await?;
        }
    }
    for (table, _) in items::tables() {
        let (key, only) = if table == "settings" { ("key", format!("WHERE key IN ('{}')", items::SETTINGS.join("', '"))) } else { ("id", "WHERE 1".into()) };
        sqlx::query(AssertSqlSafe(format!("INSERT INTO sync_rows (tbl, id, dirty) SELECT '{table}', {key}, 1 FROM {table} {only} ON CONFLICT DO NOTHING"))).execute(&mut *c).await?;
    }
    Ok(())
}

fn name_of(seq: i64) -> String {
    format!("{seq:012}.rnc")
}

struct Sent {
    names: Vec<String>,
    remote: usize,
}

impl Vault {
    pub async fn sync_state(&self) -> Result<SyncState> {
        let running = self.sync.running.lock().expect("no holder panics").clone();
        let mut c = self.pool.acquire().await?;
        let config = config(&mut c).await?;
        let mut shown = Vec::new();
        let mut names = HashMap::new();
        for t in targets(&mut c).await? {
            let (pending, _) = pending(&mut c, &config, &t).await?;
            names.extend(self.device_names(&t));
            let locked = t.manifest.encrypted && self.sync.key(&t.id).is_none();
            let unread = self.sync.unread.lock().expect("no holder panics").get(&t.id).copied().unwrap_or(0);
            shown.push(TargetState {
                encrypted: t.manifest.encrypted,
                locked,
                running: running.as_ref() == Some(&t.id),
                last_success: t.last_success,
                pending,
                unread,
                error: t.error,
                id: t.id,
                provider: t.provider,
                path: t.path,
                mode: t.mode,
                frequency: t.frequency,
            });
        }
        let named = |id: &str| if id.is_empty() { "Sync".into() } else { names.get(id).cloned().unwrap_or_else(|| "Another device".into()) };
        let conflicts = conflicts::list(&mut c, named).await?;
        let providers = std::env::home_dir().map(|home| providers::find(&home)).unwrap_or_default();
        Ok(SyncState { config, targets: shown, conflicts, providers })
    }

    fn device_names(&self, t: &Target) -> HashMap<String, String> {
        let root = Path::new(&t.path);
        let (files, _) = folder::list(&root.join("devices")).unwrap_or_default();
        files.iter().filter_map(|f| f.strip_suffix(".json")).filter_map(|id| Some((id.to_string(), folder::device(root, id)?.name))).collect()
    }

    pub async fn set_sync(&self, new: Config) -> Result<SyncState> {
        if new.spaces.as_ref().is_some_and(Vec::is_empty) {
            return Err(Error::msg("Choose at least one space."));
        }
        let _turn = self.sync.turn.lock().await;
        let mut tx = self.pool.begin().await?;
        let old = config(&mut tx).await?;
        if (&old.contents, &old.spaces) != (&new.contents, &new.spaces) {
            // What was left out so far is looked at again, here and in the folder
            for sql in ["UPDATE sync_rows SET dirty = 1, skipped = 0 WHERE dirty OR vv != '{}'", "DELETE FROM sync_files", "UPDATE sync_targets SET last_snapshot = 0"] {
                sqlx::query(sql).execute(&mut *tx).await?;
            }
        }
        set(&mut tx, "config", &new).await?;
        tx.commit().await?;
        self.sync_state().await
    }

    pub async fn add_target(&self, new: NewTarget) -> Result<SyncState> {
        let _turn = self.sync.turn.lock().await;
        let chosen = PathBuf::from(&new.path);
        if !chosen.is_dir() {
            return Err(Error::msg("That folder does not exist."));
        }
        let own = self.dir.canonicalize()?;
        if chosen.canonicalize()?.starts_with(&own) {
            return Err(Error::msg("Choose a folder outside of the one where rnote keeps its vault."));
        }
        let password = new.password.filter(|p| !p.is_empty());
        let (root, manifest, key) = off(move || {
            // The rnote folder itself may have been chosen
            let root = if chosen.join("manifest.json").is_file() && chosen.file_name().is_some_and(|n| n == "rnote") { chosen } else { chosen.join("rnote") };
            let found = Manifest::read(&root)?;
            let (manifest, key) = match found {
                Some(m) if m.encrypted => {
                    let key = m.unlock(password.as_deref().ok_or_else(|| Error::msg("There is an encrypted rnote folder already. Type its password."))?)?;
                    (m, Some(key))
                }
                Some(_) if password.is_some() => return Err(Error::msg("There is an rnote folder without encryption already. Choose another folder, or leave the password empty.")),
                Some(m) => (m, None),
                None => {
                    let made = Manifest::new(password.as_deref())?;
                    made.0.write(&root)?;
                    made
                }
            };
            Ok((root, manifest, key))
        })
        .await?;
        let id = Uuid::new_v4().to_string();
        let mut tx = self.pool.begin().await?;
        let path = root.to_string_lossy().into_owned();
        let all = targets(&mut tx).await?;
        if all.iter().any(|t| t.path == path) {
            return Err(Error::msg("That folder is in the list already."));
        }
        check_mode(&all, None, new.schedule.mode)?;
        sqlx::query("INSERT INTO sync_targets (id, provider, path, mode, frequency, manifest, position) SELECT ?, ?, ?, ?, ?, ?, COALESCE(MAX(position), 0) + 1 FROM sync_targets")
            .bind(&id)
            .bind(&new.provider)
            .bind(&path)
            .bind(new.schedule.mode)
            .bind(new.schedule.frequency)
            .bind(Json(&manifest))
            .execute(&mut *tx)
            .await?;
        if new.schedule.mode == Mode::Sync {
            enrol(&mut tx).await?;
        }
        // Choosing how often is how the first one is switched on
        if all.is_empty() && new.schedule.mode != Mode::Manual && new.schedule.frequency >= 0 {
            let on = Config { auto: true, ..config(&mut tx).await? };
            set(&mut tx, "config", &on).await?;
        }
        if let Some(key) = key {
            self.sync.remember(&id, key)?;
        }
        tx.commit().await?;
        self.sync_state().await
    }

    pub async fn set_target(&self, id: &str, new: &Schedule) -> Result<SyncState> {
        let _turn = self.sync.turn.lock().await;
        let mut tx = self.pool.begin().await?;
        let all = targets(&mut tx).await?;
        let old = all.iter().find(|t| t.id == id).ok_or(sqlx::Error::RowNotFound)?;
        check_mode(&all, Some(id), new.mode)?;
        sqlx::query("UPDATE sync_targets SET mode = ?, frequency = ?, failures = 0 WHERE id = ?").bind(new.mode).bind(new.frequency).bind(id).execute(&mut *tx).await?;
        if new.mode == Mode::Sync && old.mode != Mode::Sync {
            enrol(&mut tx).await?;
        }
        tx.commit().await?;
        self.sync_state().await
    }

    pub async fn unlock_target(&self, id: &str, password: String) -> Result<SyncState> {
        let manifest: Json<Manifest> = sqlx::query_scalar("SELECT manifest FROM sync_targets WHERE id = ?").bind(id).fetch_one(&self.pool).await?;
        let key = off(move || manifest.0.unlock(&password)).await?;
        self.sync.remember(id, key)?;
        sqlx::query("UPDATE sync_targets SET failures = 0, error = NULL WHERE id = ?").bind(id).execute(&self.pool).await?;
        self.sync_state().await
    }

    pub async fn remove_target(&self, id: &str) -> Result<SyncState> {
        let _turn = self.sync.turn.lock().await;
        sqlx::query("DELETE FROM sync_targets WHERE id = ?").bind(id).execute(&self.pool).await?;
        self.sync.unlocked.lock().expect("no holder panics").remove(id);
        self.sync.keys.remove(id);
        self.sync_state().await
    }

    /// Runs one target or all of them, whatever their schedule says.
    pub async fn sync_now(&self, id: Option<&str>) -> Result<Changes> {
        let all = targets(&mut *self.pool.acquire().await?).await?;
        let (mut changed, mut failed) = (None, None);
        for target in all.iter().filter(|t| id.is_none_or(|id| id == t.id)) {
            match self.run_target(&target.id).await {
                Ok(new) => changed = new.or(changed),
                Err(e) => failed = Some(e),
            }
        }
        match failed {
            // What another target brought in must reach the interface
            Some(e) if changed.is_none() => Err(e),
            _ => Ok(changed.unwrap_or_default()),
        }
    }

    /// Runs what is due at `now` in milliseconds. Returns whether anything ran and what it brought in.
    pub async fn run_due(&self, now: i64) -> Result<(bool, Option<Changes>)> {
        let mut due = Vec::new();
        {
            let mut c = self.pool.acquire().await?;
            let config = config(&mut c).await?;
            if !config.auto {
                return Ok((false, None));
            }
            for t in targets(&mut c).await? {
                if t.mode == Mode::Manual || t.frequency < 0 || (t.manifest.encrypted && self.sync.key(&t.id).is_none()) {
                    continue;
                }
                if t.failures > 0 {
                    if now - t.last_try >= (30_000 << t.failures.min(7)).min(60 * MINUTE) {
                        due.push(t.id);
                    }
                    continue;
                }
                let ready = if t.frequency > 0 {
                    now - t.last_try >= t.frequency * MINUTE
                } else {
                    let (count, last) = pending(&mut c, &config, &t).await?;
                    let look = t.mode == Mode::Sync && now - t.last_try >= LOOK;
                    look || t.last_success == 0 || (count > 0 && (now - last >= PAUSE || now - t.last_try >= LONGEST))
                };
                if ready {
                    due.push(t.id);
                }
            }
        }
        let ran = !due.is_empty();
        let mut changed = None;
        for id in due {
            match self.run_target(&id).await {
                Ok(new) => changed = new.or(changed),
                // It is kept with the target
                Err(e) => eprintln!("sync: {e}"),
            }
        }
        Ok((ran, changed))
    }

    async fn run_target(&self, id: &str) -> Result<Option<Changes>> {
        let _turn = self.sync.turn.lock().await;
        let Some(target) = targets(&mut *self.pool.acquire().await?).await?.into_iter().find(|t| t.id == id) else { return Ok(None) };
        *self.sync.running.lock().expect("no holder panics") = Some(id.into());
        let began = millis();
        let done = self.work_on(&target, began).await;
        *self.sync.running.lock().expect("no holder panics") = None;
        let error = done.as_ref().err().map(ToString::to_string);
        sqlx::query("UPDATE sync_targets SET last_try = ?1, last_success = IIF(?2 IS NULL, ?1, last_success), failures = IIF(?2 IS NULL, 0, failures + 1), error = ?2 WHERE id = ?3")
            .bind(began)
            .bind(error)
            .bind(id)
            .execute(&self.pool)
            .await?;
        if done? { self.load().await.map(Some) } else { Ok(None) }
    }

    /// Returns whether other devices changed something here.
    async fn work_on(&self, target: &Target, began: i64) -> Result<bool> {
        let root = PathBuf::from(&target.path);
        let key = self.sync.key(&target.id);
        if target.manifest.encrypted && key.is_none() {
            return Err(Error::msg("The folder is encrypted. Type its password to go on."));
        }
        let (place, known) = (root.clone(), target.manifest.clone());
        off(move || {
            if !place.parent().is_some_and(Path::is_dir) {
                return Err(Error::msg("The folder is not there. Check that the provider’s app is running and signed in."));
            }
            match Manifest::read(&place)? {
                Some(found) if found.same(&known) => Ok(()),
                Some(_) => Err(Error::msg("Another rnote folder lies there now. Remove this one from the list and add it again.")),
                // Emptied by someone. Everything goes there again.
                None => known.write(&place),
            }
        })
        .await?;
        let mut changed = false;
        if target.mode == Mode::Sync {
            changed = self.exchange(target, &root, key).await?;
        }
        let every = if target.mode == Mode::Sync { DAY } else { 0 };
        if began - target.last_snapshot >= every {
            self.back_up(target, &root, key, began).await?;
        }
        Ok(changed)
    }

    /// Sends our changes and takes in those of other devices.
    async fn exchange(&self, target: &Target, root: &Path, key: Option<Key>) -> Result<bool> {
        let (config, me) = self.identify(root).await?;
        let mut sent = self.send(root, key, &config, &me).await?;
        let wanted = items::files(&mut *self.pool.acquire().await?, &config).await?;
        let (dir, place) = (self.dir.clone(), root.to_path_buf());
        off(move || push_files(&dir, &place, key.as_ref(), &wanted)).await?;

        // Files of other devices we have not read
        let read: HashSet<String> = sqlx::query_scalar::<_, String>("SELECT name FROM sync_files").fetch_all(&self.pool).await?.into_iter().collect();
        let (place, own) = (root.to_path_buf(), me.clone());
        let (names, entries, mut unread) = off(move || {
            let (mut names, mut entries) = (Vec::new(), Vec::<Entry>::new());
            let (devices, mut unread) = folder::list(&place.join("changes"))?;
            for device in devices.iter().filter(|d| **d != own) {
                let (files, remote) = folder::list(&place.join("changes").join(device))?;
                unread += remote;
                for file in files.iter().filter(|f| f.ends_with(".rnc")) {
                    let name = format!("{device}/{file}");
                    if read.contains(&name) {
                        continue;
                    }
                    // A file that is still on its way is read the next time
                    let body = std::fs::read(place.join("changes").join(&name)).ok().and_then(|f| folder::unpack(&f, key.as_ref(), &name).ok());
                    match body.and_then(|b| serde_json::from_slice::<Vec<Entry>>(&b).ok()) {
                        Some(found) => {
                            entries.extend(found);
                            names.push(name);
                        }
                        None => unread += 1,
                    }
                }
            }
            Ok((names, entries, unread))
        })
        .await?;

        let waiting: bool = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM sync_waiting)").fetch_one(&self.pool).await?;
        let mut changed = false;
        if !names.is_empty() || waiting {
            let mut tx = self.pool.begin().await?;
            sqlx::query("PRAGMA defer_foreign_keys = ON").execute(&mut *tx).await?;
            let schema = Schema::open(&mut tx, &config.contents).await?;
            let next = rev(&mut tx).await? + 1;
            set(&mut tx, "applying", &1).await?;
            let touched = changes::apply(&mut tx, &schema, &config, &me, entries, next).await?;
            sqlx::query("DELETE FROM sync_state WHERE key = 'applying'").execute(&mut *tx).await?;
            changes::tidy(&mut tx, &touched).await?;
            for name in names {
                sqlx::query("INSERT OR IGNORE INTO sync_files VALUES (?)").bind(name).execute(&mut *tx).await?;
            }
            changed = !touched.is_empty();
            if changed {
                set(&mut tx, "rev", &next).await?;
            }
            tx.commit().await?;
            // What had to be put right goes out at once
            let more = self.send(root, key, &config, &me).await?;
            sent.names.extend(more.names);
        }
        let wanted = items::files(&mut *self.pool.acquire().await?, &config).await?;
        let (dir, place) = (self.dir.clone(), root.to_path_buf());
        let (fetched, missing) = off(move || pull_files(&dir, &place, key.as_ref(), &wanted)).await?;
        unread += missing + sent.remote;
        self.sync.unread.lock().expect("no holder panics").insert(target.id.clone(), unread);
        self.sign(root, &config, &me, !sent.names.is_empty()).await?;
        Ok(changed || fetched > 0)
    }

    /// Makes sure that no other copy of this vault goes by the same name.
    async fn identify(&self, root: &Path) -> Result<(Config, String)> {
        let mut tx = self.pool.begin().await?;
        let config = config(&mut tx).await?;
        let mut me = device_id(&mut tx).await?;
        let nonces: Vec<String> = get(&mut tx, "nonces").await?.unwrap_or_default();
        let (place, id) = (root.to_path_buf(), me.clone());
        let there = off(move || Ok(folder::device(&place, &id))).await?;
        match there {
            Some(device) if !nonces.contains(&device.nonce) => {
                me = Uuid::new_v4().to_string();
                set(&mut tx, "device", &me).await?;
                // These were counted under the old name but never went out
                let body: Vec<Json<Vec<Entry>>> = sqlx::query_scalar("SELECT body FROM sync_outbox").fetch_all(&mut *tx).await?;
                for e in body.into_iter().flat_map(|b| b.0) {
                    sqlx::query("UPDATE sync_rows SET dirty = 1, hash = NULL WHERE tbl = ? AND id = ?").bind(e.table).bind(e.id).execute(&mut *tx).await?;
                }
                sqlx::query("DELETE FROM sync_outbox").execute(&mut *tx).await?;
            }
            // The folder was emptied, or it is new
            None if !nonces.is_empty() => {
                sqlx::query("UPDATE sync_rows SET queued = 1, skipped = 0 WHERE vv != '{}'").execute(&mut *tx).await?;
                sqlx::query("DELETE FROM sync_outbox").execute(&mut *tx).await?;
            }
            _ => {}
        }
        tx.commit().await?;
        Ok((config, me))
    }

    async fn sign(&self, root: &Path, config: &Config, me: &str, wrote: bool) -> Result<()> {
        let (place, id) = (root.to_path_buf(), me.to_string());
        let there = off(move || Ok(folder::device(&place, &id))).await?;
        if let Some(d) = &there
            && !wrote
            && d.name == config.device_name
        {
            return Ok(());
        }
        let nonce = Uuid::new_v4().to_string();
        // Either may lie there if this stops halfway
        let known: Vec<&str> = there.iter().map(|d| d.nonce.as_str()).chain([nonce.as_str()]).collect();
        set(&mut *self.pool.acquire().await?, "nonces", &known).await?;
        let device = folder::Device { name: config.device_name.clone(), nonce: nonce.clone(), seen: now() };
        let path = folder::device_path(root, me);
        off(move || folder::write(&path, &serde_json::to_vec_pretty(&device).map_err(|e| Error::msg(e.to_string()))?)).await
    }

    /// Writes our changes to the folder. The outbox keeps them until that worked.
    async fn send(&self, root: &Path, key: Option<Key>, config: &Config, me: &str) -> Result<Sent> {
        let mut tx = self.pool.begin().await?;
        let schema = Schema::open(&mut tx, &config.contents).await?;
        changes::collect(&mut tx, config, &schema, me).await?;
        tx.commit().await?;
        let dir = root.join("changes").join(me);
        let place = dir.clone();
        let (own, remote) = off(move || folder::list(&place)).await?;
        let old: Vec<String> = if own.len() >= MANY && remote == 0 { self.merge_files(&dir, key, me, own).await? } else { Vec::new() };
        let mut names = Vec::new();
        loop {
            let next: Option<(i64, String)> = sqlx::query_as("SELECT seq, body FROM sync_outbox ORDER BY seq LIMIT 1").fetch_optional(&self.pool).await?;
            let Some((seq, body)) = next else { break };
            let name = name_of(seq);
            let (path, purpose) = (dir.join(&name), format!("{me}/{name}"));
            off(move || folder::write(&path, &folder::pack(body.as_bytes(), key.as_ref(), &purpose)?)).await?;
            sqlx::query("DELETE FROM sync_outbox WHERE seq = ?").bind(seq).execute(&self.pool).await?;
            names.push(name);
        }
        off(move || {
            for name in old {
                std::fs::remove_file(dir.join(name))?;
            }
            Ok(())
        })
        .await?;
        Ok(Sent { names, remote })
    }

    /// Puts the last version of everything we ever sent into the outbox. Returns the files that are not needed after that.
    async fn merge_files(&self, dir: &Path, key: Option<Key>, me: &str, own: Vec<String>) -> Result<Vec<String>> {
        let (place, device, files) = (dir.to_path_buf(), me.to_string(), own.clone());
        let last = off(move || {
            let mut last: BTreeMap<(String, String), Entry> = BTreeMap::new();
            for file in &files {
                let body = folder::unpack(&std::fs::read(place.join(file))?, key.as_ref(), &format!("{device}/{file}"))?;
                for e in serde_json::from_slice::<Vec<Entry>>(&body).map_err(|e| Error::msg(e.to_string()))? {
                    // Files are in order, so a later one has the newer version
                    last.insert((e.table.clone(), e.id.clone()), e);
                }
            }
            Ok(last)
        })
        .await;
        // One that cannot be read now is no reason to stop
        let Ok(last) = last else { return Ok(Vec::new()) };
        let mut tx = self.pool.begin().await?;
        // Newer changes that wait in the outbox have to stay the last ones
        let waiting: Vec<(i64, String)> = sqlx::query_as("DELETE FROM sync_outbox RETURNING seq, body").fetch_all(&mut *tx).await?;
        for chunk in last.into_values().collect::<Vec<_>>().chunks(changes::CHUNK) {
            sqlx::query("INSERT INTO sync_outbox (body) VALUES (?)").bind(Json(chunk)).execute(&mut *tx).await?;
        }
        let mut waiting = waiting;
        waiting.sort_unstable();
        for (_, body) in waiting {
            sqlx::query("INSERT INTO sync_outbox (body) VALUES (?)").bind(body).execute(&mut *tx).await?;
        }
        tx.commit().await?;
        Ok(own)
    }
}

/// Several folders can hold backups, but only one can carry changes between devices.
fn check_mode(all: &[Target], except: Option<&str>, mode: Mode) -> Result<()> {
    if mode == Mode::Sync && all.iter().any(|t| t.mode == Mode::Sync && Some(t.id.as_str()) != except) {
        return Err(Error::msg("Only one folder can sync both ways. Set the other one to backup first."));
    }
    Ok(())
}

fn file_purpose(name: &str) -> String {
    format!("attachments/{name}")
}

/// Copies files to the folder that are not there yet. They never change once they are written.
fn push_files(dir: &Path, root: &Path, key: Option<&Key>, wanted: &HashSet<String>) -> Result<()> {
    let there: HashSet<String> = folder::list(&root.join("attachments"))?.0.into_iter().collect();
    for name in wanted.iter().map(|id| crate::files::file_name(id)).filter(|n| !there.contains(n)) {
        let Ok(data) = std::fs::read(dir.join("attachments").join(&name)) else { continue };
        folder::write(&root.join("attachments").join(&name), &folder::pack(&data, key, &file_purpose(&name))?)?;
    }
    Ok(())
}

/// Fetches files that are missing here. Returns how many came and how many have not arrived in the folder.
fn pull_files(dir: &Path, root: &Path, key: Option<&Key>, wanted: &HashSet<String>) -> Result<(usize, usize)> {
    let (mut fetched, mut missing) = (0, 0);
    for name in wanted.iter().map(|id| crate::files::file_name(id)) {
        let path = dir.join("attachments").join(&name);
        if path.exists() {
            continue;
        }
        match std::fs::read(root.join("attachments").join(&name)).ok().and_then(|f| folder::unpack(&f, key, &file_purpose(&name)).ok()) {
            Some(data) => {
                folder::write(&path, &data)?;
                fetched += 1;
            }
            None => missing += 1,
        }
    }
    Ok((fetched, missing))
}
