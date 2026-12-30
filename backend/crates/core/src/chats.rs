//! AI chats and the changes agents propose. Nothing an agent suggests is written before approval.

use crate::{
    calendar::EventInput,
    notes::NewNote,
    notifications,
    planning::{
        drafts::{self, PlanEdit},
        records::{self, Records},
        roadmap::{self, Roadmap},
    },
    tasks::NewTask,
    vault::{Changes, Error, Result, Vault, now},
};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sqlx::SqliteConnection;

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Thread {
    pub id: String,
    pub title: String,
    pub agent_id: String,
    pub model_id: String,
    pub thinking: String,
    pub pinned: bool,
    pub updated_at: String,
    #[serde(skip)]
    pub session_id: Option<String>,
    #[serde(skip)]
    pub session_agent: Option<String>,
    #[sqlx(skip)]
    pub messages: Vec<Message>,
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Message {
    pub id: String,
    #[serde(skip)]
    pub thread_id: String,
    pub role: String,
    pub agent_id: String,
    pub content: String,
    #[sqlx(json)]
    pub mentions: Value,
    #[sqlx(json)]
    pub trace: Vec<String>,
    pub created_at: String,
    #[sqlx(skip)]
    pub proposals: Vec<Proposal>,
}

#[derive(Debug, Clone, Serialize, sqlx::FromRow)]
#[serde(rename_all = "camelCase")]
pub struct Proposal {
    pub id: String,
    #[serde(skip)]
    pub message_id: String,
    pub kind: String,
    pub title: String,
    pub target_label: String,
    pub summary: String,
    pub diff_before: Option<String>,
    pub diff_after: String,
    pub status: String,
    #[serde(skip)]
    #[sqlx(json)]
    pub payload: Action,
}

/// What an approved proposal writes
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "tool", rename_all = "snake_case")]
pub enum Action {
    CreateTask(NewTask),
    CreateEvent(EventInput),
    CreateNote(NewNote),
    /// `before` is the text the agent worked from
    UpdateNote { id: String, before: String, content: String },
    /// The stages name the tasks by id
    CreateRoadmap { roadmap: Box<Roadmap>, tasks: Vec<NewTask> },
    /// `before` is when the roadmap the agent worked from was last changed
    UpdateRoadmap { roadmap: Box<Roadmap>, before: String, tasks: Vec<NewTask> },
    /// A new plan of another kind, or a change to one
    EditPlan(PlanEdit),
}

/// The items an approval has to show again
#[derive(Default)]
struct Written {
    notes: Vec<String>,
    roadmaps: Vec<String>,
    records: Records,
    removed: Vec<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThreadInput {
    pub id: String,
    pub title: String,
    pub agent_id: String,
    pub model_id: String,
    pub thinking: String,
    #[serde(default)]
    pub pinned: bool,
}

pub struct NewMessage<'a> {
    pub thread_id: &'a str,
    pub role: &'a str,
    pub agent_id: &'a str,
    pub content: &'a str,
    pub mentions: Value,
    pub trace: Vec<String>,
    pub proposals: Vec<Proposal>,
}

pub(crate) async fn all(c: &mut SqliteConnection) -> Result<Vec<Thread>> {
    let ids: Vec<String> = sqlx::query_scalar("SELECT id FROM ai_threads ORDER BY updated_at DESC").fetch_all(&mut *c).await?;
    let mut threads = Vec::new();
    for id in ids {
        threads.push(one(c, &id).await?);
    }
    Ok(threads)
}

async fn one(c: &mut SqliteConnection, id: &str) -> Result<Thread> {
    let mut thread: Thread = sqlx::query_as("SELECT id, title, agent_id, model_id, thinking, pinned, updated_at, session_id, session_agent FROM ai_threads WHERE id = ?").bind(id).fetch_one(&mut *c).await?;
    thread.messages = sqlx::query_as("SELECT id, thread_id, role, agent_id, content, mentions, trace, created_at FROM ai_messages WHERE thread_id = ? ORDER BY created_at, rowid").bind(id).fetch_all(&mut *c).await?;
    let proposals: Vec<Proposal> = sqlx::query_as("SELECT p.* FROM ai_proposals p JOIN ai_messages m ON m.id = p.message_id WHERE m.thread_id = ? ORDER BY p.position").bind(id).fetch_all(c).await?;
    for p in proposals {
        if let Some(message) = thread.messages.iter_mut().find(|m| m.id == p.message_id) {
            message.proposals.push(p);
        }
    }
    Ok(thread)
}

async fn apply(c: &mut SqliteConnection, action: Action, written: &mut Written) -> Result<()> {
    match action {
        Action::CreateTask(task) => crate::tasks::insert(c, &task).await.map(drop)?,
        Action::CreateEvent(event) => crate::calendar::save(c, &event).await.map(drop)?,
        Action::CreateNote(note) => written.notes.push(crate::notes::insert(c, &note).await?.id),
        Action::UpdateNote { id, before, content } => {
            let note = crate::notes::one(c, &id).await?;
            if note.content != before {
                return Err(Error::msg(format!("“{}” has changed since the agent read it. Ask the agent again to work from the current text.", note.title)));
            }
            crate::notes::write(c, &id, &content).await?;
            written.notes.push(id);
        }
        Action::CreateRoadmap { roadmap, tasks } => {
            for task in &tasks {
                crate::tasks::insert(c, task).await?;
            }
            roadmap::save(c, &roadmap).await?;
            written.roadmaps.push(roadmap.id);
        }
        Action::UpdateRoadmap { roadmap, before, tasks } => {
            let now: Option<String> = sqlx::query_scalar("SELECT updated_at FROM roadmaps WHERE id = ?").bind(&roadmap.id).fetch_optional(&mut *c).await?;
            if now.is_none_or(|now| now != before) {
                return Err(Error::msg(format!("“{}” has changed since the agent read it. Ask the agent again to work from the current roadmap.", roadmap.title)));
            }
            for task in &tasks {
                crate::tasks::insert(c, task).await?;
            }
            roadmap::save(c, &roadmap).await?;
            written.roadmaps.push(roadmap.id);
        }
        Action::EditPlan(edit) => drafts::apply(c, &edit, &mut written.records, &mut written.removed).await?,
    }
    Ok(())
}

impl Vault {
    pub async fn thread(&self, id: &str) -> Result<Thread> {
        one(&mut *self.pool.acquire().await?, id).await
    }

    async fn thread_changes(&self, id: &str) -> Result<Changes> {
        Ok(Changes { threads: vec![self.thread(id).await?], ..Default::default() })
    }

    pub async fn save_thread(&self, t: ThreadInput) -> Result<Changes> {
        sqlx::query(
            "INSERT INTO ai_threads (id, title, agent_id, model_id, thinking, pinned, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)
             ON CONFLICT(id) DO UPDATE SET title = ?2, agent_id = ?3, model_id = ?4, thinking = ?5, pinned = ?6",
        )
        .bind(&t.id)
        .bind(t.title.trim())
        .bind(&t.agent_id)
        .bind(&t.model_id)
        .bind(&t.thinking)
        .bind(t.pinned)
        .bind(now())
        .execute(&self.pool)
        .await?;
        self.thread_changes(&t.id).await
    }

    pub async fn delete_thread(&self, id: &str) -> Result<Changes> {
        sqlx::query("DELETE FROM ai_threads WHERE id = ?").bind(id).execute(&self.pool).await?;
        sqlx::query("DELETE FROM notifications WHERE target_view = 'ai' AND target_id = ?").bind(id).execute(&self.pool).await?;
        Ok(Changes { removed: vec![id.into()], ..self.notifications().await? })
    }

    /// The CLI's own session, so the next message continues it
    pub async fn set_session(&self, thread_id: &str, agent_id: &str, session_id: Option<&str>) -> Result<()> {
        sqlx::query("UPDATE ai_threads SET session_agent = ?, session_id = ? WHERE id = ?").bind(agent_id).bind(session_id).bind(thread_id).execute(&self.pool).await?;
        Ok(())
    }

    pub async fn add_message(&self, m: NewMessage<'_>) -> Result<Changes> {
        let mut tx = self.pool.begin().await?;
        let id = uuid::Uuid::new_v4().to_string();
        sqlx::query("INSERT INTO ai_messages VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
            .bind(&id)
            .bind(m.thread_id)
            .bind(m.role)
            .bind(m.agent_id)
            .bind(m.content)
            .bind(m.mentions.to_string())
            .bind(sqlx::types::Json(&m.trace))
            .bind(now())
            .execute(&mut *tx)
            .await?;
        for (position, p) in m.proposals.iter().enumerate() {
            sqlx::query("INSERT INTO ai_proposals VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')")
                .bind(&p.id)
                .bind(&id)
                .bind(position as i64)
                .bind(&p.kind)
                .bind(&p.title)
                .bind(&p.target_label)
                .bind(&p.summary)
                .bind(&p.diff_before)
                .bind(&p.diff_after)
                .bind(sqlx::types::Json(&p.payload))
                .execute(&mut *tx)
                .await?;
        }
        sqlx::query("UPDATE ai_threads SET updated_at = ? WHERE id = ?").bind(now()).bind(m.thread_id).execute(&mut *tx).await?;
        let thread = one(&mut tx, m.thread_id).await?;
        let mut changes = Changes::default();
        if !m.proposals.is_empty() {
            let count = m.proposals.len();
            let title = if count == 1 { "1 change is waiting for approval".to_string() } else { format!("{count} changes are waiting for approval") };
            notifications::add(&mut tx, notifications::New { key: format!("approval:{id}"), kind: "agent_approval", title, detail: thread.title.clone(), view: "ai", target: m.thread_id }).await?;
            changes.notifications = Some(notifications::all(&mut tx).await?);
        }
        tx.commit().await?;
        changes.threads.push(thread);
        Ok(changes)
    }

    /// Applies or dismisses one pending proposal, or all of a message. Either all of them are written or none.
    pub async fn resolve_proposals(&self, message_id: &str, proposal_id: Option<&str>, approve: bool) -> Result<Changes> {
        let read_only = self.setting("preferences").await?.is_some_and(|p| p["agentWriteApproval"] == "read_only");
        if approve && read_only {
            return Err(Error::msg("Agents are set to read-only in Settings, so changes cannot be applied."));
        }
        let mut tx = self.pool.begin().await?;
        let pending: Vec<Proposal> = sqlx::query_as("SELECT * FROM ai_proposals WHERE message_id = ?1 AND status = 'pending' AND (?2 IS NULL OR id = ?2) ORDER BY position")
            .bind(message_id)
            .bind(proposal_id)
            .fetch_all(&mut *tx)
            .await?;
        let mut written = Written::default();
        let edits = approve && pending.iter().any(|p| matches!(p.payload, Action::EditPlan(_) | Action::UpdateRoadmap { .. }));
        let files = if edits { records::files(&mut tx).await? } else { Default::default() };
        for p in pending {
            sqlx::query("UPDATE ai_proposals SET status = ? WHERE id = ?").bind(if approve { "approved" } else { "dismissed" }).bind(&p.id).execute(&mut *tx).await?;
            if approve {
                apply(&mut tx, p.payload, &mut written).await?;
            }
        }
        let open: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM ai_proposals WHERE message_id = ? AND status = 'pending'").bind(message_id).fetch_one(&mut *tx).await?;
        if open == 0 {
            sqlx::query("DELETE FROM notifications WHERE key = ?").bind(format!("approval:{message_id}")).execute(&mut *tx).await?;
        }
        let thread_id: String = sqlx::query_scalar("SELECT thread_id FROM ai_messages WHERE id = ?").bind(message_id).fetch_one(&mut *tx).await?;
        let mut changes = Changes { threads: vec![one(&mut tx, &thread_id).await?], notifications: Some(notifications::all(&mut tx).await?), ..Default::default() };
        if approve {
            written.notes.sort();
            written.notes.dedup();
            changes.records = written.records;
            changes.removed = written.removed;
            for id in written.roadmaps {
                changes.roadmaps.push(roadmap::one(&mut tx, &id).await?);
            }
            for id in written.notes {
                changes.notes.push(crate::notes::one(&mut tx, &id).await?);
            }
            changes.tasks = Some(crate::tasks::all(&mut tx).await?);
            changes.events = Some(crate::calendar::all(&mut tx).await?);
        }
        let kept = if edits { records::files(&mut tx).await? } else { Default::default() };
        tx.commit().await?;
        self.remove_files(files.difference(&kept));
        Ok(changes)
    }
}
