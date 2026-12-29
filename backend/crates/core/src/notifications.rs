use crate::{
    calendar::date_time,
    text,
    vault::{Changes, Result, Vault, now, timezone},
};
use chrono::{DateTime, Duration, NaiveDateTime, SecondsFormat, Utc};
use serde::Serialize;
use sqlx::SqliteConnection;

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Notification {
    pub id: String,
    pub kind: String,
    pub title: String,
    pub detail: String,
    pub target_view: String,
    pub target_id: Option<String>,
    pub read: bool,
    pub snoozed_until: Option<String>,
    pub created_at: String,
}

pub(crate) struct New<'a> {
    pub key: String,
    pub kind: &'a str,
    pub title: String,
    pub detail: String,
    pub view: &'a str,
    pub target: &'a str,
}

pub(crate) async fn all(c: &mut SqliteConnection) -> Result<Vec<Notification>> {
    let sql = "SELECT id, kind, title, detail, target_view, target_id, read, snoozed_until, created_at FROM notifications ORDER BY created_at DESC LIMIT 200";
    Ok(sqlx::query_as(sql).fetch_all(c).await?)
}

/// Adds it once per key. Returns nothing when it is already there.
pub(crate) async fn add(c: &mut SqliteConnection, new: New<'_>) -> Result<Option<Notification>> {
    let sql = "INSERT INTO notifications (id, key, kind, title, detail, target_view, target_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(key) DO NOTHING RETURNING id, kind, title, detail, target_view, target_id, read, snoozed_until, created_at";
    let query = sqlx::query_as(sql).bind(uuid::Uuid::new_v4().to_string()).bind(new.key).bind(new.kind).bind(new.title).bind(new.detail).bind(new.view).bind(new.target);
    Ok(query.bind(now()).fetch_optional(c).await?)
}

impl Vault {
    /// Finds what is due at `at`. Returns the new notifications and whether the list changed.
    pub async fn check_reminders(&self, at: DateTime<Utc>) -> Result<(Vec<Notification>, bool)> {
        let prefs = self.setting("preferences").await?.unwrap_or_default();
        let lead = Duration::minutes(prefs["reminderLeadMinutes"].as_i64().unwrap_or(15).clamp(0, 1440));
        let mut tx = self.pool.begin().await?;
        let clock: NaiveDateTime = at.with_timezone(&timezone(&mut tx).await).naive_local();
        let today = clock.date().to_string();
        let stamp = at.to_rfc3339_opts(SecondsFormat::Millis, true);
        let mut found = Vec::new();

        for event in crate::calendar::all(&mut tx).await? {
            let next = event.occurrences.iter().find_map(|o| {
                let (day, time) = o.start.split_once('T')?;
                let start = date_time(day, if event.all_day { "09:00" } else { time }).ok()?;
                let until = if event.all_day { start + Duration::hours(12) } else { start };
                (start - lead <= clock && clock < until).then_some((o, time))
            });
            let Some((occurrence, time)) = next else { continue };
            let title = if event.all_day { event.title.clone() } else { format!("{time} — {}", event.title) };
            let detail = event.location.clone().unwrap_or_else(|| if event.all_day { "All day today".into() } else { format!("Until {}", &occurrence.end[11..]) });
            let key = format!("event:{}:{}", event.id, occurrence.start);
            found.extend(add(&mut tx, New { key, kind: "calendar", title, detail, view: "calendar", target: &event.id }).await?);
        }

        for task in crate::tasks::all(&mut tx).await?.iter().filter(|t| !t.completed) {
            let Some(due) = task.due_date.as_deref() else { continue };
            let title = text::plain(&task.title);
            let new = if due < today.as_str() {
                New { key: format!("overdue:{}:{due}", task.id), kind: "overdue", title: format!("Overdue: {title}"), detail: format!("This was due on {due}."), view: "tasks", target: &task.id }
            } else {
                let start = date_time(due, task.due_time.as_deref().unwrap_or("09:00"))?;
                let begin = if task.due_time.is_some() { start - lead } else { start };
                if clock < begin || due != today {
                    continue;
                }
                let detail = task.due_time.as_ref().map_or("Due today".into(), |t| format!("Due today at {t}"));
                New { key: format!("task:{}:{start}", task.id), kind: "reminder", title, detail, view: "tasks", target: &task.id }
            };
            found.extend(add(&mut tx, new).await?);
        }

        let gone = sqlx::query(
            "DELETE FROM notifications WHERE (target_view = 'tasks' AND target_id NOT IN (SELECT id FROM tasks WHERE completed_at IS NULL AND deleted_at IS NULL))
             OR (target_view = 'calendar' AND target_id NOT IN (SELECT id FROM events))",
        )
        .execute(&mut *tx)
        .await?
        .rows_affected();

        let awake: Vec<Notification> = sqlx::query_as(
            "UPDATE notifications SET snoozed_until = NULL, read = 0, created_at = ?1 WHERE snoozed_until <= ?1
             RETURNING id, kind, title, detail, target_view, target_id, read, snoozed_until, created_at",
        )
        .bind(stamp)
        .fetch_all(&mut *tx)
        .await?;
        found.extend(awake);
        tx.commit().await?;
        let changed = gone > 0 || !found.is_empty();
        Ok((found, changed))
    }

    pub async fn notifications(&self) -> Result<Changes> {
        Ok(Changes { notifications: Some(all(&mut *self.pool.acquire().await?).await?), ..Default::default() })
    }

    /// Without an id this marks all of them.
    pub async fn mark_read(&self, id: Option<&str>, read: bool) -> Result<Changes> {
        sqlx::query("UPDATE notifications SET read = ?1 WHERE ?2 IS NULL OR id = ?2").bind(read).bind(id).execute(&self.pool).await?;
        self.notifications().await
    }

    pub async fn snooze(&self, id: &str, until: DateTime<Utc>) -> Result<Changes> {
        let until = until.to_rfc3339_opts(SecondsFormat::Millis, true);
        sqlx::query("UPDATE notifications SET snoozed_until = ?, read = 1 WHERE id = ?").bind(until).bind(id).execute(&self.pool).await?;
        self.notifications().await
    }
}
