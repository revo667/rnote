use crate::vault::{Changes, Error, Result, Vault, now};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::{SqliteConnection, types::Json};
use std::collections::{HashMap, HashSet};

/// How long before a milestone its reminder comes, unless the milestone says otherwise
pub(crate) const NOTIFY_BEFORE_DAYS: i64 = 3;

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Roadmap {
    pub id: String,
    pub space_id: String,
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subtitle: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default)]
    pub favorite: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub template_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default_view: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scale: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    #[sqlx(skip)]
    pub statuses: Vec<Status>,
    #[sqlx(skip)]
    pub stages: Vec<Stage>,
    #[sqlx(skip)]
    pub milestones: Vec<Milestone>,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub id: String,
    pub roadmap_id: String,
    pub name: String,
    /// backlog, active, review or done
    pub kind: String,
    #[sqlx(rename = "position")]
    pub order: i64,
    #[serde(default)]
    pub color: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Stage {
    pub id: String,
    pub roadmap_id: String,
    pub parent_id: Option<String>,
    pub title: String,
    pub description: String,
    pub status_id: String,
    pub priority: String,
    pub start_date: Option<String>,
    pub end_date: Option<String>,
    pub completed_at: Option<String>,
    pub progress: i64,
    #[sqlx(rename = "position")]
    pub order: i64,
    #[sqlx(json)]
    pub tags: Vec<String>,
    #[serde(default)]
    #[sqlx(json)]
    pub attachments: Vec<Attachment>,
    #[sqlx(skip)]
    pub task_ids: Vec<String>,
    #[sqlx(skip)]
    pub note_ids: Vec<String>,
    #[sqlx(skip)]
    pub dependency_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Attachment {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub size_label: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Milestone {
    pub id: String,
    pub roadmap_id: String,
    pub stage_id: Option<String>,
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    pub target_date: String,
    pub completed_at: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub notify_before_days: Option<i64>,
    #[serde(default)]
    #[sqlx(skip)]
    pub note_ids: Vec<String>,
}

/// `template` is what the interface needs to build a roadmap from it
#[derive(Debug, Clone, Serialize, Deserialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct SavedTemplate {
    pub id: String,
    pub space_id: String,
    #[sqlx(json)]
    pub template: Value,
}

fn date_ok(date: &str) -> Result<()> {
    chrono::NaiveDate::parse_from_str(date, "%Y-%m-%d").map(drop).map_err(|_| Error::msg(format!("{date} is not a valid date.")))
}

/// Whether following `next` from any id leads back to it
fn has_cycle<'a>(ids: impl Iterator<Item = &'a str>, next: &HashMap<&'a str, Vec<&'a str>>) -> bool {
    let mut left: HashMap<&str, usize> = ids.map(|id| (id, next.get(id).map_or(0, Vec::len))).collect();
    let mut back: HashMap<&str, Vec<&str>> = HashMap::new();
    for (from, targets) in next {
        for to in targets {
            back.entry(to).or_default().push(from);
        }
    }
    let mut free: Vec<&str> = left.iter().filter(|(_, n)| **n == 0).map(|(id, _)| *id).collect();
    let mut done = 0;
    while let Some(id) = free.pop() {
        done += 1;
        for from in back.get(id).into_iter().flatten() {
            let n = left.get_mut(from).expect("every id was counted");
            *n -= 1;
            if *n == 0 {
                free.push(from);
            }
        }
    }
    done < left.len()
}

impl Roadmap {
    /// The plan as lines of text
    pub(crate) fn text(&self) -> String {
        let mut lines = vec![self.title.clone()];
        lines.extend(self.stages.iter().map(|s| {
            let state = self.statuses.iter().find(|x| x.id == s.status_id).map_or("", |x| x.name.as_str());
            let dates = [&s.start_date, &s.end_date].map(|d| d.as_deref().unwrap_or("…")).join(" → ");
            format!("● {} · {state} · {dates} · {}%{}", s.title, s.progress, if s.description.is_empty() { String::new() } else { format!("\n  {}", s.description) })
        }));
        lines.extend(self.milestones.iter().map(|m| format!("◇ {} · {}{}", m.title, m.target_date, if m.completed_at.is_some() { " · done" } else { "" })));
        lines.join("\n")
    }

    /// Stops anything the screens could not show again.
    pub fn check(&self) -> Result<()> {
        let stages: HashSet<&str> = self.stages.iter().map(|s| s.id.as_str()).collect();
        let statuses: HashSet<&str> = self.statuses.iter().map(|s| s.id.as_str()).collect();
        if statuses.is_empty() {
            return Err(Error::msg("A roadmap needs at least one status."));
        }
        let (mut parents, mut dependencies) = (HashMap::new(), HashMap::new());
        for s in &self.stages {
            for date in [&s.start_date, &s.end_date].into_iter().flatten() {
                date_ok(date)?;
            }
            if let (Some(start), Some(end)) = (&s.start_date, &s.end_date)
                && end < start
            {
                return Err(Error::msg(format!("“{}” ends before it starts.", s.title)));
            }
            if !statuses.contains(s.status_id.as_str()) {
                return Err(Error::msg(format!("The status of “{}” no longer exists.", s.title)));
            }
            if s.parent_id.iter().chain(&s.dependency_ids).any(|id| !stages.contains(id.as_str())) {
                return Err(Error::msg(format!("“{}” refers to a stage that no longer exists.", s.title)));
            }
            parents.insert(s.id.as_str(), s.parent_id.iter().map(String::as_str).collect::<Vec<_>>());
            let mut needs: Vec<&str> = s.dependency_ids.iter().map(String::as_str).collect();
            needs.sort_unstable();
            needs.dedup();
            dependencies.insert(s.id.as_str(), needs);
        }
        if has_cycle(stages.iter().copied(), &parents) {
            return Err(Error::msg("A stage cannot be part of itself."));
        }
        if has_cycle(stages.iter().copied(), &dependencies) {
            return Err(Error::msg("The stages depend on each other in a circle."));
        }
        for m in &self.milestones {
            date_ok(&m.target_date)?;
            if m.stage_id.as_ref().is_some_and(|id| !stages.contains(id.as_str())) {
                return Err(Error::msg(format!("“{}” refers to a stage that no longer exists.", m.title)));
            }
        }
        Ok(())
    }
}

pub(crate) async fn all(c: &mut SqliteConnection) -> Result<Vec<Roadmap>> {
    let ids: Vec<String> = sqlx::query_scalar("SELECT id FROM roadmaps ORDER BY updated_at DESC").fetch_all(&mut *c).await?;
    let mut found = Vec::new();
    for id in ids {
        found.push(one(c, &id).await?);
    }
    Ok(found)
}

pub(crate) async fn one(c: &mut SqliteConnection, id: &str) -> Result<Roadmap> {
    let mut r: Roadmap = sqlx::query_as("SELECT * FROM roadmaps WHERE id = ?").bind(id).fetch_one(&mut *c).await?;
    r.statuses = sqlx::query_as("SELECT * FROM roadmap_statuses WHERE roadmap_id = ? ORDER BY position").bind(id).fetch_all(&mut *c).await?;
    r.stages = sqlx::query_as("SELECT * FROM roadmap_stages WHERE roadmap_id = ? ORDER BY position").bind(id).fetch_all(&mut *c).await?;
    r.milestones = sqlx::query_as("SELECT * FROM roadmap_milestones WHERE roadmap_id = ? ORDER BY position").bind(id).fetch_all(&mut *c).await?;
    let place: HashMap<String, usize> = r.stages.iter().enumerate().map(|(i, s)| (s.id.clone(), i)).collect();

    let sql = "SELECT d.stage_id, d.depends_on FROM roadmap_dependencies d JOIN roadmap_stages s ON s.id = d.stage_id WHERE s.roadmap_id = ? ORDER BY d.rowid";
    let needs: Vec<(String, String)> = sqlx::query_as(sql).bind(id).fetch_all(&mut *c).await?;
    for (stage, on) in needs {
        r.stages[place[&stage]].dependency_ids.push(on);
    }
    let sql = "SELECT l.stage_id, l.note_id, l.task_id FROM roadmap_links l JOIN roadmap_stages s ON s.id = l.stage_id WHERE s.roadmap_id = ? ORDER BY l.position";
    let links: Vec<(String, Option<String>, Option<String>)> = sqlx::query_as(sql).bind(id).fetch_all(&mut *c).await?;
    for (stage, note, task) in links {
        let stage = &mut r.stages[place[&stage]];
        stage.note_ids.extend(note);
        stage.task_ids.extend(task);
    }
    let sql = "SELECT l.milestone_id, l.note_id FROM roadmap_links l JOIN roadmap_milestones m ON m.id = l.milestone_id WHERE m.roadmap_id = ? ORDER BY l.position";
    let links: Vec<(String, String)> = sqlx::query_as(sql).bind(id).fetch_all(c).await?;
    for (milestone, note) in links {
        if let Some(m) = r.milestones.iter_mut().find(|m| m.id == milestone) {
            m.note_ids.push(note);
        }
    }
    Ok(r)
}

/// Links a stage or a milestone to notes or tasks. One that was deleted meanwhile is left out.
async fn link(c: &mut SqliteConnection, owner: &str, owner_id: &str, kind: &str, ids: &[String]) -> Result<()> {
    let sql = format!("INSERT INTO roadmap_links ({owner}_id, {kind}_id, position) SELECT ?1, id, ?3 FROM {kind}s WHERE id = ?2");
    for (position, id) in ids.iter().enumerate() {
        sqlx::query(sqlx::AssertSqlSafe(sql.clone())).bind(owner_id).bind(id).bind(position as i64).execute(&mut *c).await?;
    }
    Ok(())
}

/// Writes the whole roadmap in place of the stored one.
pub(crate) async fn save(c: &mut SqliteConnection, r: &Roadmap) -> Result<()> {
    r.check()?;
    sqlx::query(
        "INSERT INTO roadmaps (id, space_id, title, subtitle, description, favorite, template_id, default_view, scale, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10)
         ON CONFLICT(id) DO UPDATE SET space_id = ?2, title = ?3, subtitle = ?4, description = ?5, favorite = ?6, template_id = ?7, default_view = ?8, scale = ?9, updated_at = ?10",
    )
    .bind(&r.id)
    .bind(&r.space_id)
    .bind(&r.title)
    .bind(&r.subtitle)
    .bind(&r.description)
    .bind(r.favorite)
    .bind(&r.template_id)
    .bind(&r.default_view)
    .bind(&r.scale)
    .bind(now())
    .execute(&mut *c)
    .await?;
    for table in ["roadmap_milestones", "roadmap_stages", "roadmap_statuses"] {
        sqlx::query(sqlx::AssertSqlSafe(format!("DELETE FROM {table} WHERE roadmap_id = ?"))).bind(&r.id).execute(&mut *c).await?;
    }
    for s in &r.statuses {
        sqlx::query("INSERT INTO roadmap_statuses (id, roadmap_id, name, kind, position, color) VALUES (?, ?, ?, ?, ?, ?)")
            .bind(&s.id)
            .bind(&r.id)
            .bind(&s.name)
            .bind(&s.kind)
            .bind(s.order)
            .bind(&s.color)
            .execute(&mut *c)
            .await?;
    }
    for s in &r.stages {
        sqlx::query(
            "INSERT INTO roadmap_stages (id, roadmap_id, parent_id, status_id, title, description, priority, start_date, end_date, completed_at, progress, position, tags, attachments)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(&s.id)
        .bind(&r.id)
        .bind(&s.parent_id)
        .bind(&s.status_id)
        .bind(&s.title)
        .bind(&s.description)
        .bind(&s.priority)
        .bind(&s.start_date)
        .bind(&s.end_date)
        .bind(&s.completed_at)
        .bind(s.progress.clamp(0, 100))
        .bind(s.order)
        .bind(Json(&s.tags))
        .bind(Json(&s.attachments))
        .execute(&mut *c)
        .await?;
    }
    for s in &r.stages {
        for on in &s.dependency_ids {
            sqlx::query("INSERT OR IGNORE INTO roadmap_dependencies VALUES (?, ?)").bind(&s.id).bind(on).execute(&mut *c).await?;
        }
        link(c, "stage", &s.id, "note", &s.note_ids).await?;
        link(c, "stage", &s.id, "task", &s.task_ids).await?;
    }
    for (position, m) in r.milestones.iter().enumerate() {
        sqlx::query("INSERT INTO roadmap_milestones (id, roadmap_id, stage_id, title, description, target_date, completed_at, notify_before_days, position) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
            .bind(&m.id)
            .bind(&r.id)
            .bind(&m.stage_id)
            .bind(&m.title)
            .bind(&m.description)
            .bind(&m.target_date)
            .bind(&m.completed_at)
            .bind(m.notify_before_days)
            .bind(position as i64)
            .execute(&mut *c)
            .await?;
        link(c, "milestone", &m.id, "note", &m.note_ids).await?;
    }
    Ok(())
}

pub(crate) async fn templates(c: &mut SqliteConnection) -> Result<Vec<SavedTemplate>> {
    Ok(sqlx::query_as("SELECT id, space_id, template FROM roadmap_templates ORDER BY created_at, rowid").fetch_all(c).await?)
}

async fn files(c: &mut SqliteConnection, roadmap_id: &str) -> Result<HashSet<String>> {
    let sql = "SELECT a.value ->> '$.id' FROM roadmap_stages s, json_each(s.attachments) a WHERE s.roadmap_id = ?";
    Ok(sqlx::query_scalar::<_, String>(sql).bind(roadmap_id).fetch_all(c).await?.into_iter().collect())
}

impl Vault {
    pub async fn roadmap(&self, id: &str) -> Result<Roadmap> {
        one(&mut *self.pool.acquire().await?, id).await
    }

    pub async fn save_roadmap(&self, roadmap: Roadmap, rev: Option<i64>) -> Result<Changes> {
        let mut tx = self.pool.begin().await?;
        crate::sync::keep_unseen(&mut tx, "roadmaps", &roadmap.id, rev).await?;
        let before = files(&mut tx, &roadmap.id).await?;
        save(&mut tx, &roadmap).await?;
        let after = files(&mut tx, &roadmap.id).await?;
        let saved = one(&mut tx, &roadmap.id).await?;
        tx.commit().await?;
        self.remove_files(before.difference(&after));
        Ok(Changes { roadmaps: vec![saved], ..Default::default() })
    }

    /// Its tasks and notes stay in the vault.
    pub async fn delete_roadmap(&self, id: &str) -> Result<Changes> {
        let mut tx = self.pool.begin().await?;
        let old = files(&mut tx, id).await?;
        sqlx::query("DELETE FROM roadmaps WHERE id = ?").bind(id).execute(&mut *tx).await?;
        sqlx::query("DELETE FROM notifications WHERE target_view = 'planning' AND target_id = ?").bind(id).execute(&mut *tx).await?;
        let notifications = Some(crate::notifications::all(&mut tx).await?);
        tx.commit().await?;
        self.remove_files(old.iter());
        Ok(Changes { removed: vec![id.into()], notifications, ..Default::default() })
    }

    async fn template_changes(&self) -> Result<Changes> {
        Ok(Changes { roadmap_templates: Some(templates(&mut *self.pool.acquire().await?).await?), ..Default::default() })
    }

    pub async fn save_roadmap_template(&self, t: SavedTemplate) -> Result<Changes> {
        sqlx::query("INSERT INTO roadmap_templates VALUES (?1, ?2, ?3, ?4) ON CONFLICT(id) DO UPDATE SET template = ?3")
            .bind(&t.id)
            .bind(&t.space_id)
            .bind(Json(&t.template))
            .bind(now())
            .execute(&self.pool)
            .await?;
        self.template_changes().await
    }

    pub async fn delete_roadmap_template(&self, id: &str) -> Result<Changes> {
        sqlx::query("DELETE FROM roadmap_templates WHERE id = ?").bind(id).execute(&self.pool).await?;
        self.template_changes().await
    }
}
