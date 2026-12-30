use crate::{
    calendar::EventInput,
    chats::ThreadInput,
    notes::{Look, NewNote, NotePatch, Placed},
    planning::{
        records::{Removal, Save},
        roadmap::{Roadmap, SavedTemplate},
    },
    sync::{Choice, Config, NewTarget, Schedule},
    tasks::{NewTask, TaskPatch},
    vault::{Changes, Error, Result, Vault},
};
use chrono::{DateTime, Utc};
use serde::Deserialize;
use serde_json::Value;

/// Everything the frontend can ask of the vault. `frontend/src/api/contracts` has the same list.
#[derive(Debug, Deserialize)]
#[serde(tag = "method", content = "params", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Request {
    Load,
    CreateNote(NewNote),
    /// `rev` is the `syncRev` the interface had when the edit began
    SaveNote { id: String, content: String, rev: Option<i64> },
    RenameNote { id: String, title: String },
    UpdateNote { id: String, patch: NotePatch },
    PurgeNote { id: String },
    CreateSpace { id: String, name: String, pattern: String },
    RenameSpace { id: String, name: String },
    /// What it holds moves to the space `into`
    DeleteSpace { id: String, into: String },
    CreateFolder { id: String, space_id: String, parent_id: Option<String>, name: String },
    RenameFolder { id: String, name: String },
    DeleteFolder { id: String },
    /// Into another folder, or to the top of a space
    MoveFolder { id: String, space_id: String, parent_id: Option<String> },
    Arrange { order: Vec<Placed> },
    StyleSpace { id: String, look: Look },
    StyleFolder { id: String, look: Look },
    CreateTask(NewTask),
    UpdateTask { id: String, patch: TaskPatch },
    DeleteTask { id: String },
    SaveEvent(EventInput),
    DeleteEvent { id: String },
    /// The whole roadmap, in place of the stored one
    SaveRoadmap { roadmap: Roadmap, rev: Option<i64> },
    DeleteRoadmap { id: String },
    SaveRoadmapTemplate(SavedTemplate),
    DeleteRoadmapTemplate { id: String },
    /// Rows of the other plans. What belongs to a deleted row goes with it.
    ChangeRecords { save: Vec<Save>, delete: Vec<Removal> },
    SyncState,
    SetSync(Config),
    AddTarget(NewTarget),
    SetTarget { id: String, schedule: Schedule },
    UnlockTarget { id: String, password: String },
    /// The files in the folder stay
    RemoveTarget { id: String },
    /// Without an id every target
    SyncNow { id: Option<String> },
    Backups,
    /// Without a target it is one of the safety copies on this Mac
    RestoreBackup { target: Option<String>, name: String },
    ResolveConflict { id: String, choice: Choice },
    Search { query: String },
    MarkRead { id: Option<String>, read: bool },
    Snooze { id: String, until: DateTime<Utc> },
    SavePreferences { value: Value },
    SaveSetting { key: String, value: Value },
    SaveThread(ThreadInput),
    DeleteThread { id: String },
    ResolveProposals { message_id: String, proposal_id: Option<String>, approve: bool },
    AddAttachment { id: String, note_id: String, name: String, data: String },
    /// A file for a stage, which names it in its attachments
    StoreFile { id: String, data: String },
    ReadAttachment { id: String },
}

impl Vault {
    pub async fn handle(&self, request: Request) -> Result<Value> {
        use Request::*;
        let changes = match request {
            Load => self.load().await,
            CreateNote(note) => self.create_note(note).await,
            SaveNote { id, content, rev } => self.save_note(&id, &content, rev).await,
            RenameNote { id, title } => self.rename_note(&id, &title).await,
            UpdateNote { id, patch } => self.update_note(&id, patch).await,
            PurgeNote { id } => self.purge_note(&id).await,
            CreateSpace { id, name, pattern } => self.create_space(&id, &name, &pattern).await,
            RenameSpace { id, name } => self.rename_space(&id, &name).await,
            DeleteSpace { id, into } => self.delete_space(&id, &into).await,
            CreateFolder { id, space_id, parent_id, name } => self.create_folder(&id, &space_id, parent_id.as_deref(), &name).await,
            RenameFolder { id, name } => self.rename_folder(&id, &name).await,
            DeleteFolder { id } => self.delete_folder(&id).await,
            MoveFolder { id, space_id, parent_id } => self.move_folder(&id, &space_id, parent_id.as_deref()).await,
            Arrange { order } => self.arrange(&order).await,
            StyleSpace { id, look } => self.style_space(&id, &look).await,
            StyleFolder { id, look } => self.style_folder(&id, &look).await,
            CreateTask(task) => self.create_task(task).await,
            UpdateTask { id, patch } => self.update_task(&id, patch).await,
            DeleteTask { id } => self.delete_task(&id).await,
            SaveEvent(event) => self.save_event(event).await,
            DeleteEvent { id } => self.delete_event(&id).await,
            SaveRoadmap { roadmap, rev } => self.save_roadmap(roadmap, rev).await,
            DeleteRoadmap { id } => self.delete_roadmap(&id).await,
            SaveRoadmapTemplate(template) => self.save_roadmap_template(template).await,
            DeleteRoadmapTemplate { id } => self.delete_roadmap_template(&id).await,
            ChangeRecords { save, delete } => self.change_records(save, delete).await,
            SyncState => return json(&self.sync_state().await?),
            SetSync(config) => return json(&self.set_sync(config).await?),
            AddTarget(target) => return json(&self.add_target(target).await?),
            SetTarget { id, schedule } => return json(&self.set_target(&id, &schedule).await?),
            UnlockTarget { id, password } => return json(&self.unlock_target(&id, password).await?),
            RemoveTarget { id } => return json(&self.remove_target(&id).await?),
            SyncNow { id } => self.sync_now(id.as_deref()).await,
            Backups => return json(&self.backups().await?),
            RestoreBackup { target, name } => self.restore_backup(target.as_deref(), &name).await,
            ResolveConflict { id, choice } => self.resolve_conflict(&id, choice).await,
            Search { query } => return json(&self.search(&query, 100).await?),
            MarkRead { id, read } => self.mark_read(id.as_deref(), read).await,
            Snooze { id, until } => self.snooze(&id, until).await,
            SavePreferences { value } => self.save_preferences(&value).await,
            SaveSetting { key, value } => self.set_setting(&key, &value).await.map(|_| Changes::default()),
            SaveThread(thread) => self.save_thread(thread).await,
            DeleteThread { id } => self.delete_thread(&id).await,
            ResolveProposals { message_id, proposal_id, approve } => self.resolve_proposals(&message_id, proposal_id.as_deref(), approve).await,
            AddAttachment { id, note_id, name, data } => self.add_attachment(&id, &note_id, &name, &data).await,
            StoreFile { id, data } => self.store_file(&id, &data).map(|_| Changes::default()),
            ReadAttachment { id } => return Ok(Value::String(self.read_attachment(&id).await?)),
        }?;
        json(&changes)
    }
}

fn json(value: &impl serde::Serialize) -> Result<Value> {
    serde_json::to_value(value).map_err(|e| Error::msg(e.to_string()))
}
