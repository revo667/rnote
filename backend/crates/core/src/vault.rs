use crate::{calendar::Event, chats::Thread, notes::Note, notifications::Notification, planning::{records::Records, roadmap::{Roadmap, SavedTemplate}}, sync::Live, tasks::Task};
use chrono::{SecondsFormat, Utc};
use serde::Serialize;
use sqlx::{
    SqliteConnection, SqlitePool,
    sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePoolOptions},
};
use std::{
    path::{Path, PathBuf},
    sync::Arc,
};

#[derive(Debug)]
pub enum Error {
    Db(sqlx::Error),
    Io(std::io::Error),
    /// Safe to show to the user as it is
    Message(String),
}

pub type Result<T> = std::result::Result<T, Error>;

impl Error {
    pub fn msg(text: impl Into<String>) -> Self {
        Self::Message(text.into())
    }
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Db(sqlx::Error::RowNotFound) => write!(f, "That item no longer exists."),
            Self::Db(e) => write!(f, "The vault could not be read or written: {e}"),
            Self::Io(e) => write!(f, "The file could not be read or written: {e}"),
            Self::Message(text) => write!(f, "{text}"),
        }
    }
}

impl std::error::Error for Error {}

impl From<sqlx::Error> for Error {
    fn from(e: sqlx::Error) -> Self {
        Self::Db(e)
    }
}

impl From<std::io::Error> for Error {
    fn from(e: std::io::Error) -> Self {
        Self::Io(e)
    }
}

pub fn now() -> String {
    Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true)
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Space {
    pub id: String,
    pub name: String,
    pub pattern: String,
    pub icon: Option<String>,
    pub color: Option<String>,
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Folder {
    pub id: String,
    pub space_id: String,
    pub parent_id: Option<String>,
    pub name: String,
    pub position: i64,
    pub icon: Option<String>,
    pub color: Option<String>,
    pub card: bool,
}

/// What a write changed. `notes`, `threads`, `roadmaps` and `records` hold only the changed ones, every other list is complete.
#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Changes {
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub notes: Vec<Note>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub spaces: Option<Vec<Space>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub folders: Option<Vec<Folder>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tasks: Option<Vec<Task>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub events: Option<Vec<Event>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub notifications: Option<Vec<Notification>>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub threads: Vec<Thread>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub roadmaps: Vec<Roadmap>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub roadmap_templates: Option<Vec<SavedTemplate>>,
    /// Rows of the other plans by table
    #[serde(skip_serializing_if = "Records::is_empty")]
    pub records: Records,
    /// Everything is in here, so what is missing is gone
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub complete: bool,
    /// The last sync that replaced something
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sync_rev: Option<i64>,
    /// Ids of notes, chats, roadmaps and records that are gone for good
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub removed: Vec<String>,
    /// How many items an import brought in
    #[serde(skip_serializing_if = "Option::is_none")]
    pub imported: Option<usize>,
    /// How many of them an earlier import had brought in already
    #[serde(skip_serializing_if = "Option::is_none")]
    pub skipped: Option<usize>,
    /// Names of what an import could not bring in
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub left_out: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub settings: Option<serde_json::Map<String, serde_json::Value>>,
}

#[derive(Clone)]
pub struct Vault {
    pub(crate) pool: SqlitePool,
    pub(crate) dir: PathBuf,
    pub(crate) sync: Arc<Live>,
}

impl Vault {
    /// Opens `dir/vault.sqlite`, creating it on first use.
    pub async fn open(dir: &Path) -> Result<Self> {
        Self::open_with(dir, Box::new(crate::sync::NoKeys)).await
    }

    /// `keys` remembers the keys of encrypted backup folders outside the vault.
    pub async fn open_with(dir: &Path, keys: Box<dyn crate::sync::KeyStore>) -> Result<Self> {
        std::fs::create_dir_all(dir.join("attachments"))?;
        let options = SqliteConnectOptions::new()
            .filename(dir.join("vault.sqlite"))
            .create_if_missing(true)
            .foreign_keys(true)
            .journal_mode(SqliteJournalMode::Wal);
        // One connection puts all writes in order
        let pool = SqlitePoolOptions::new().max_connections(1).connect_with(options).await?;
        sqlx::migrate!("../../migrations").run(&pool).await.map_err(|e| Error::Db(e.into()))?;
        crate::sync::watch(&mut *pool.acquire().await?).await?;
        Ok(Self { pool, dir: dir.to_path_buf(), sync: Arc::new(Live::new(keys)) })
    }

    pub async fn load(&self) -> Result<Changes> {
        let mut c = self.pool.acquire().await?;
        Ok(Changes {
            notes: crate::notes::all(&mut c).await?,
            spaces: Some(spaces(&mut c).await?),
            folders: Some(folders(&mut c).await?),
            tasks: Some(crate::tasks::all(&mut c).await?),
            events: Some(crate::calendar::all(&mut c).await?),
            notifications: Some(crate::notifications::all(&mut c).await?),
            threads: crate::chats::all(&mut c).await?,
            roadmaps: crate::planning::roadmap::all(&mut c).await?,
            roadmap_templates: Some(crate::planning::roadmap::templates(&mut c).await?),
            records: crate::planning::records::all(&mut c).await?,
            settings: Some(settings(&mut c).await?),
            complete: true,
            sync_rev: Some(crate::sync::rev(&mut c).await?),
            ..Default::default()
        })
    }

    pub async fn setting(&self, key: &str) -> Result<Option<serde_json::Value>> {
        let text: Option<String> = sqlx::query_scalar("SELECT value FROM settings WHERE key = ?").bind(key).fetch_optional(&self.pool).await?;
        Ok(text.and_then(|t| serde_json::from_str(&t).ok()))
    }

    pub async fn set_setting(&self, key: &str, value: &serde_json::Value) -> Result<()> {
        sqlx::query("INSERT INTO settings VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
            .bind(key)
            .bind(value.to_string())
            .execute(&self.pool)
            .await?;
        Ok(())
    }

    /// The time zone the user works in
    pub async fn timezone(&self) -> chrono_tz::Tz {
        match self.pool.acquire().await {
            Ok(mut c) => timezone(&mut c).await,
            Err(_) => chrono_tz::UTC,
        }
    }

    pub async fn save_preferences(&self, value: &serde_json::Value) -> Result<Changes> {
        self.set_setting("preferences", value).await?;
        // Event times are shown in the preferred time zone
        Ok(Changes { events: Some(crate::calendar::all(&mut *self.pool.acquire().await?).await?), ..Default::default() })
    }
}

pub(crate) async fn timezone(c: &mut SqliteConnection) -> chrono_tz::Tz {
    let text: Option<String> = sqlx::query_scalar("SELECT value ->> '$.timezone' FROM settings WHERE key = 'preferences'").fetch_optional(c).await.ok().flatten();
    text.and_then(|t| t.parse().ok()).unwrap_or(chrono_tz::UTC)
}

pub(crate) async fn spaces(c: &mut SqliteConnection) -> Result<Vec<Space>> {
    Ok(sqlx::query_as("SELECT id, name, pattern, icon, color FROM spaces ORDER BY position").fetch_all(c).await?)
}

pub(crate) async fn folders(c: &mut SqliteConnection) -> Result<Vec<Folder>> {
    Ok(sqlx::query_as("SELECT * FROM folders ORDER BY position, name").fetch_all(c).await?)
}

async fn settings(c: &mut SqliteConnection) -> Result<serde_json::Map<String, serde_json::Value>> {
    let rows: Vec<(String, String)> = sqlx::query_as("SELECT key, value FROM settings").fetch_all(c).await?;
    Ok(rows.into_iter().filter_map(|(k, v)| Some((k, serde_json::from_str(&v).ok()?))).collect())
}
