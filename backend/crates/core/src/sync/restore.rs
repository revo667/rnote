//! The list of backups, and bringing one back.

use super::{
    Config, Contents, changes, config, device_id, folder,
    items::{self, Schema},
    off, pull_files, rev, set,
    snapshot::{self, Snapshot},
    targets,
};
use crate::vault::{Changes, Error, Result, Vault, spaces};
use serde::Serialize;
use sqlx::{AssertSqlSafe, SqliteConnection};
use std::{
    collections::{HashMap, HashSet},
    path::PathBuf,
};

/// Safety copies that stay on this Mac
const KEPT: usize = 10;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Backup {
    /// Nothing for a safety copy on this Mac
    target: Option<String>,
    provider: String,
    name: String,
    created_at: String,
    size: u64,
    device: String,
}

/// Points links whose other end is missing somewhere else. A child that cannot be without its parent goes.
async fn repair(c: &mut SqliteConnection) -> Result<()> {
    loop {
        let broken: Vec<(String, i64, String, i64)> = sqlx::query_as("SELECT \"table\", rowid, parent, fkid FROM pragma_foreign_key_check").fetch_all(&mut *c).await?;
        if broken.is_empty() {
            return Ok(());
        }
        let fallback = spaces(c).await?.into_iter().next().map(|s| s.id);
        for (table, row, parent, link) in broken {
            let column: String = sqlx::query_scalar("SELECT \"from\" FROM pragma_foreign_key_list(?) WHERE id = ?").bind(&table).bind(link).fetch_one(&mut *c).await?;
            let required: bool = sqlx::query_scalar("SELECT \"notnull\" FROM pragma_table_info(?) WHERE name = ?").bind(&table).bind(&column).fetch_one(&mut *c).await?;
            let other = if parent == "spaces" { fallback.clone() } else { None };
            let sql = if required && other.is_none() {
                format!("DELETE FROM \"{table}\" WHERE rowid = ?1 AND ?2 IS NULL")
            } else {
                let also = if table == "tasks" && parent == "notes" { ", position = NULL" } else { "" };
                format!("UPDATE \"{table}\" SET \"{column}\" = ?2{also} WHERE rowid = ?1")
            };
            sqlx::query(AssertSqlSafe(sql)).bind(row).bind(other).execute(&mut *c).await?;
        }
    }
}

/// Makes the chosen contents and spaces what they were in the backup. Everything else stays.
async fn put_back(c: &mut SqliteConnection, data: &Snapshot) -> Result<()> {
    sqlx::query("PRAGMA defer_foreign_keys = ON").execute(&mut *c).await?;
    let schema = Schema::open(c, &data.contents).await?;
    if let Some(name) = data.items.keys().find(|name| schema.get(name).is_none()) {
        return Err(Error::msg(format!("The backup holds “{name}”, which this version of rnote does not know. Nothing was changed.")));
    }
    let scope = Config { spaces: data.spaces.clone(), ..Default::default() };
    let mut touched = Vec::new();
    for name in schema.order.iter().rev() {
        if *name == "spaces" && data.spaces.is_some() {
            continue;
        }
        let key = &schema.tables[name].key;
        let rows = data.items.get(*name).map(Vec::as_slice).unwrap_or_default();
        let wanted: HashSet<&str> = rows.iter().filter_map(|r| r[key].as_str()).collect();
        for id in schema.ids(c, name).await? {
            if wanted.contains(id.as_str()) {
                continue;
            }
            let Some(row) = schema.read(c, name, &id).await? else { continue };
            if scope.selects(schema.space_of(c, name, &row).await?.as_deref()) {
                schema.tables[name].delete(c, &id).await?;
                touched.push((name.to_string(), id));
            }
        }
    }
    for name in &schema.order {
        let key = &schema.tables[name].key;
        for row in data.items.get(*name).into_iter().flatten() {
            let id = row[key].as_str().ok_or_else(|| Error::msg("The backup is damaged. Nothing was changed."))?;
            if schema.read(c, name, id).await?.is_some_and(|now| items::plain_text(&now) == items::plain_text(row)) {
                continue;
            }
            // Two items cannot have the same day or uid
            match *name {
                "notes" => sqlx::query("UPDATE notes SET daily_date = NULL WHERE daily_date = ? AND id != ?").bind(row["daily_date"].as_str()).bind(id).execute(&mut *c).await?,
                "events" => sqlx::query("UPDATE events SET uid = uid || '-' || id WHERE uid = ? AND id != ?").bind(row["uid"].as_str()).bind(id).execute(&mut *c).await?,
                _ => Default::default(),
            };
            schema.put(c, name, row).await?;
            touched.push((name.to_string(), id.to_string()));
        }
    }
    repair(c).await?;
    changes::tidy(c, &touched).await
}

impl Vault {
    fn safety_dir(&self) -> PathBuf {
        self.dir.join("backups")
    }

    /// Every backup in every folder and on this Mac, the newest first
    pub async fn backups(&self) -> Result<Vec<Backup>> {
        let (all, own, me) = {
            let mut c = self.pool.acquire().await?;
            (targets(&mut c).await?, config(&mut c).await?.device_name, device_id(&mut c).await?)
        };
        let mut places: Vec<_> = all.iter().map(|t| (Some(t.id.clone()), t.provider.clone(), PathBuf::from(&t.path).join("snapshots"), self.device_names(t))).collect();
        places.push((None, "local".into(), self.safety_dir(), HashMap::new()));
        off(move || {
            let mut found = Vec::new();
            for (target, provider, dir, names) in places {
                // A folder that is not there now has no backups to offer
                let (files, _) = folder::list(&dir).unwrap_or_default();
                for name in files {
                    let Some((time, device)) = snapshot::parts(&name) else { continue };
                    let device = if me.starts_with(device) { own.clone() } else { names.iter().find(|(id, _)| id.starts_with(device)).map_or("Another device".into(), |(_, n)| n.clone()) };
                    let size = std::fs::metadata(dir.join(&name)).map_or(0, |m| m.len());
                    found.push(Backup { target: target.clone(), provider: provider.clone(), created_at: time.to_rfc3339_opts(chrono::SecondsFormat::Millis, true), size, device, name });
                }
            }
            found.sort_by(|a, b| b.created_at.cmp(&a.created_at));
            Ok(found)
        })
        .await
    }

    pub async fn restore_backup(&self, target: Option<&str>, name: &str) -> Result<Changes> {
        let _turn = self.sync.turn.lock().await;
        if snapshot::parts(name).is_none() || name.contains(['/', '\\']) {
            return Err(Error::msg("That is not a backup."));
        }
        let (root, key) = match target {
            Some(id) => {
                let found = targets(&mut *self.pool.acquire().await?).await?.into_iter().find(|t| t.id == id).ok_or(sqlx::Error::RowNotFound)?;
                (Some(PathBuf::from(found.path)), self.sync.key(id))
            }
            None => (None, None),
        };
        let path = root.as_ref().map_or(self.safety_dir(), |r| r.join("snapshots")).join(name);
        let file = name.to_string();
        let data = off(move || Snapshot::read(&std::fs::read(path)?, key.as_ref(), &file)).await?;

        // First a copy of how everything is now
        let mut tx = self.pool.begin().await?;
        let device = device_id(&mut tx).await?;
        let all = Config { contents: Contents::ALL, spaces: None, ..config(&mut tx).await? };
        let present = Snapshot::take(&mut tx, &all).await?;
        let dir = self.safety_dir();
        off(move || {
            snapshot::store(&dir, &snapshot::new_name(&device), &serde_json::to_vec(&present).map_err(|e| Error::msg(e.to_string()))?, None)?;
            let (names, _) = folder::list(&dir)?;
            for name in names.iter().rev().skip(KEPT) {
                let _ = std::fs::remove_file(dir.join(name));
            }
            Ok(())
        })
        .await?;
        put_back(&mut tx, &data).await?;
        let next = rev(&mut tx).await? + 1;
        set(&mut tx, "rev", &next).await?;
        tx.commit().await?;
        if let Some(root) = root {
            let dir = self.dir.clone();
            off(move || pull_files(&dir, &root, key.as_ref(), &data.files)).await?;
        }
        self.load().await
    }
}
