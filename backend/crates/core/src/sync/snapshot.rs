//! Whole backups in one file.

use super::{
    Config, Contents, Target, changed_since, config, device_id,
    folder::{self, Key},
    items::{self, Schema},
    off, push_files,
};
use crate::vault::{Error, Result, Vault, now};
use chrono::{DateTime, Datelike, NaiveDateTime, Timelike, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::SqliteConnection;
use std::{
    collections::{BTreeMap, HashSet},
    path::Path,
};

const FORMAT: u32 = 1;
const STAMP: &str = "%Y%m%dT%H%M%S%3f";

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Snapshot {
    pub format: u32,
    pub created_at: String,
    pub device_name: String,
    pub contents: Contents,
    pub spaces: Option<Vec<String>>,
    /// Rows by table, as Schema::read gives them
    pub items: BTreeMap<String, Vec<Value>>,
    pub files: HashSet<String>,
}

impl Snapshot {
    pub async fn take(c: &mut SqliteConnection, config: &Config) -> Result<Self> {
        let schema = Schema::open(c, &config.contents).await?;
        let mut all = BTreeMap::new();
        for name in &schema.order {
            let mut rows = Vec::new();
            for id in schema.ids(c, name).await? {
                let Some(row) = schema.read(c, name, &id).await? else { continue };
                if config.selects(schema.space_of(c, name, &row).await?.as_deref()) {
                    rows.push(row);
                }
            }
            all.insert(name.to_string(), rows);
        }
        Ok(Self {
            format: FORMAT,
            created_at: now(),
            device_name: config.device_name.clone(),
            contents: config.contents.clone(),
            spaces: config.spaces.clone(),
            items: all,
            files: items::files(c, config).await?,
        })
    }

    pub fn read(file: &[u8], key: Option<&Key>, name: &str) -> Result<Self> {
        let broken = || Error::msg("The backup is incomplete or damaged. Nothing was changed.");
        let data: Value = serde_json::from_slice(&folder::unpack(file, key, &purpose(name))?).map_err(|_| broken())?;
        if data["format"].as_u64().is_none_or(|f| f > FORMAT.into()) {
            return Err(Error::msg("This backup was made by a newer version of rnote. Update rnote first."));
        }
        let found: Self = serde_json::from_value(data).map_err(|_| broken())?;
        if found.items.get("spaces").is_none_or(Vec::is_empty) {
            return Err(broken());
        }
        Ok(found)
    }
}

pub(super) fn purpose(name: &str) -> String {
    format!("snapshots/{name}")
}

/// When and by which device, from the name of the file
pub(super) fn parts(name: &str) -> Option<(DateTime<Utc>, &str)> {
    let (time, device) = name.strip_suffix(".rnb")?.split_once('-')?;
    Some((NaiveDateTime::parse_from_str(time, STAMP).ok()?.and_utc(), device))
}

/// Writes the backup and reads it back, so a full disk or a broken folder is noticed now.
pub(super) fn store(dir: &Path, name: &str, data: &[u8], key: Option<&Key>) -> Result<()> {
    let path = dir.join(name);
    folder::write(&path, &folder::pack(data, key, &purpose(name))?)?;
    if folder::unpack(&std::fs::read(&path)?, key, &purpose(name))? != data {
        return Err(Error::msg("The backup could not be read back."));
    }
    Ok(())
}

pub(super) fn new_name(device: &str) -> String {
    format!("{}-{}.rnb", Utc::now().format(STAMP), &device[..8.min(device.len())])
}

/// Names of backups that newer ones make needless. The last three stay, then one per hour, day and month.
fn needless(names: &[String], device: &str, at: DateTime<Utc>) -> Vec<String> {
    let mut own: Vec<(DateTime<Utc>, &String)> = names.iter().filter_map(|n| parts(n).filter(|(_, d)| device.starts_with(*d)).map(|(t, _)| (t, n))).collect();
    own.sort_by(|a, b| b.cmp(a));
    let mut taken = HashSet::new();
    let mut drop = Vec::new();
    for (i, (time, name)) in own.into_iter().enumerate() {
        let day = time.num_days_from_ce();
        let slot = match (at - time).num_hours() {
            ..24 => (0, day * 24 + time.hour() as i32),
            24..720 => (1, day),
            _ => (2, time.year() * 12 + time.month0() as i32),
        };
        if !taken.insert(slot) && i >= 3 || (at - time).num_days() > 400 {
            drop.push(name.clone());
        }
    }
    drop
}

impl Vault {
    /// Writes a backup unless nothing changed since the last one.
    pub(super) async fn back_up(&self, target: &Target, root: &Path, key: Option<Key>, began: i64) -> Result<()> {
        let mut tx = self.pool.begin().await?;
        let config = config(&mut tx).await?;
        let device = device_id(&mut tx).await?;
        let dir = root.join("snapshots");
        let place = dir.clone();
        let (there, _) = off(move || folder::list(&place)).await?;
        let own = there.iter().any(|n| parts(n).is_some_and(|(_, d)| device.starts_with(d)));
        if own && target.last_snapshot > 0 && changed_since(&mut tx, &config.contents, target.last_snapshot).await?.0 == 0 {
            tx.commit().await?;
            return Ok(());
        }
        let snapshot = Snapshot::take(&mut tx, &config).await?;
        tx.commit().await?;
        let (vault, root) = (self.dir.clone(), root.to_path_buf());
        off(move || {
            push_files(&vault, &root, key.as_ref(), &snapshot.files)?;
            let name = new_name(&device);
            store(&dir, &name, &serde_json::to_vec(&snapshot).map_err(|e| Error::msg(e.to_string()))?, key.as_ref())?;
            let mut all = there;
            all.push(name);
            for name in needless(&all, &device, Utc::now()) {
                // One too many does no harm
                let _ = std::fs::remove_file(dir.join(name));
            }
            Ok(())
        })
        .await?;
        sqlx::query("UPDATE sync_targets SET last_snapshot = ? WHERE id = ?").bind(began).bind(&target.id).execute(&self.pool).await?;
        Ok(())
    }
}
