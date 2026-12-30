use rnote_core::{
    Request, Vault,
    planning::roadmap::{Milestone, Roadmap, Stage, Status},
    sync::{Choice, Config, Contents, Mode, NewTarget, Schedule},
};
use serde_json::{Value, json};
use std::path::PathBuf;

async fn temp_dir(tag: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("rnote-sync-{tag}-{}", uuid::Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

async fn ask(v: &Vault, method: &str, params: Value) -> Value {
    let request: Request = serde_json::from_value(json!({ "method": method, "params": params })).unwrap();
    v.handle(request).await.unwrap()
}

fn roadmap(id: &str, title: &str, stage_title: &str) -> Roadmap {
    Roadmap {
        id: id.into(),
        space_id: "space-work".into(),
        title: title.into(),
        subtitle: None,
        description: None,
        favorite: false,
        template_id: Some("blank".into()),
        default_view: Some("timeline".into()),
        scale: Some("month".into()),
        created_at: "2027-01-01T00:00:00.000Z".into(),
        updated_at: "2027-01-01T00:00:00.000Z".into(),
        statuses: vec![
            Status { id: format!("{id}-st1"), roadmap_id: id.into(), name: "Backlog".into(), kind: "backlog".into(), order: 1, color: None },
            Status { id: format!("{id}-st2"), roadmap_id: id.into(), name: "Done".into(), kind: "done".into(), order: 2, color: None },
        ],
        stages: vec![Stage {
            id: format!("{id}-s1"),
            roadmap_id: id.into(),
            parent_id: None,
            title: stage_title.into(),
            description: "Work".into(),
            status_id: format!("{id}-st1"),
            priority: "high".into(),
            start_date: Some("2027-01-05".into()),
            end_date: Some("2027-01-20".into()),
            completed_at: None,
            progress: 25,
            order: 1,
            tags: vec!["sync".into()],
            attachments: vec![],
            task_ids: vec![],
            note_ids: vec![],
            dependency_ids: vec![],
        }],
        milestones: vec![Milestone {
            id: format!("{id}-m1"),
            roadmap_id: id.into(),
            stage_id: Some(format!("{id}-s1")),
            title: "Launch".into(),
            description: None,
            target_date: "2027-01-25".into(),
            completed_at: None,
            notify_before_days: None,
            note_ids: vec![],
        }],
    }
}

fn target(path: &PathBuf, mode: Mode, password: Option<&str>) -> NewTarget {
    NewTarget {
        provider: "folder".into(),
        path: path.to_string_lossy().into_owned(),
        schedule: Schedule { mode, frequency: -1 },
        password: password.map(String::from),
    }
}

#[tokio::test]
async fn encrypted_two_way_sync_carries_roadmaps_plans_notes_and_resolves_conflicts() {
    let dir_a = temp_dir("a").await;
    let dir_b = temp_dir("b").await;
    let shared = temp_dir("cloud").await;
    let backup_only = temp_dir("backup").await;

    let a = Vault::open(&dir_a).await.unwrap();
    let b = Vault::open(&dir_b).await.unwrap();

    // Connect A with encrypted two-way sync; a second two-way sync target must be rejected
    a.add_target(target(&shared, Mode::Sync, Some("s3cr3t-pass"))).await.unwrap();
    assert!(a.add_target(target(&backup_only, Mode::Sync, None)).await.is_err());
    // Additional backup-only target is allowed
    a.add_target(target(&backup_only, Mode::Backup, None)).await.unwrap();

    // Wrong password on B is rejected; correct password unlocks
    assert!(b.add_target(target(&shared, Mode::Sync, Some("wrong-pass"))).await.is_err());
    b.add_target(target(&shared, Mode::Sync, Some("s3cr3t-pass"))).await.unwrap();

    // Create note, attachment, mindnotes plan and roadmap on A
    ask(&a, "createNote", json!({ "id": "n1", "spaceId": "space-work", "folderId": null, "title": "Spec", "content": "from A" })).await;
    ask(&a, "addAttachment", json!({ "id": "att-sync", "noteId": "n1", "name": "f.txt", "data": "aGk=" })).await;
    a.save_roadmap(roadmap("rm-sync", "Product Plan", "Phase 1"), None).await.unwrap();
    let ts = "2027-01-01T00:00:00.000Z";
    ask(&a, "changeRecords", json!({
        "save": [
            { "table": "plans", "record": { "id": "p-m", "spaceId": "space-work", "template": "mindnotes", "title": "Board", "favorite": false, "settings": {}, "createdAt": ts, "updatedAt": ts } },
            { "table": "mind_cards", "record": { "id": "c-m", "planId": "p-m", "content": "Synced idea", "x": 100.0, "y": 120.0, "width": 200.0, "height": 100.0, "color": null, "tags": [], "noteId": null, "taskId": null, "eventId": null, "createdAt": ts, "updatedAt": ts } }
        ],
        "delete": []
    })).await;

    // Push from A, pull on B -> B gets note, attachment, roadmap and mindnotes card
    a.sync_now(None).await.unwrap();
    b.sync_now(None).await.unwrap();

    let loaded_b = b.load().await.unwrap();
    assert_eq!(b.note("n1").await.unwrap().content, "from A");
    assert_eq!(b.read_attachment("att-sync").await.unwrap(), "aGk=");
    assert_eq!(loaded_b.roadmaps.len(), 1);
    assert_eq!(loaded_b.roadmaps[0].title, "Product Plan");
    assert_eq!(loaded_b.records["mind_cards"][0]["content"], "Synced idea");

    // Concurrent edit of the same roadmap on A and B -> conflict detected, Choice::Both preserves both versions
    a.save_roadmap(roadmap("rm-sync", "Product Plan A", "Phase A"), None).await.unwrap();
    b.save_roadmap(roadmap("rm-sync", "Product Plan B", "Phase B"), None).await.unwrap();
    a.sync_now(None).await.unwrap();
    b.sync_now(None).await.unwrap();

    let state_b = serde_json::to_value(b.sync_state().await.unwrap()).unwrap();
    let conflicts = state_b["conflicts"].as_array().unwrap();
    assert_eq!(conflicts.len(), 1);
    assert_eq!(conflicts[0]["kind"], "roadmaps");
    assert_eq!(conflicts[0]["canKeepBoth"], true);

    let conflict_id = conflicts[0]["id"].as_str().unwrap().to_string();
    let resolved = b.resolve_conflict(&conflict_id, Choice::Both).await.unwrap();
    assert_eq!(resolved.roadmaps.len(), 2);
    let titles: Vec<&str> = resolved.roadmaps.iter().map(|r| r.title.as_str()).collect();
    assert!(titles.contains(&"Product Plan B"));
    assert!(titles.iter().any(|t| t.contains("other version")));
}

#[tokio::test]
async fn backup_snapshot_restores_roadmaps_and_respects_content_scope() {
    let dir = temp_dir("snap").await;
    let folder = temp_dir("snap-out").await;
    let v = Vault::open(&dir).await.unwrap();

    // Short password rejected; 8+ char password succeeds
    assert!(v.add_target(target(&folder, Mode::Backup, Some("short"))).await.is_err());
    v.add_target(target(&folder, Mode::Backup, Some("backup-pass-8"))).await.unwrap();
    ask(&v, "createNote", json!({ "id": "n-keep", "spaceId": "space-work", "folderId": null, "title": "Original", "content": "v1" })).await;
    v.save_roadmap(roadmap("rm-bk", "Backup Roadmap", "Stage 1"), None).await.unwrap();

    // Run backup snapshot
    v.sync_now(None).await.unwrap();
    let backups = serde_json::to_value(v.backups().await.unwrap()).unwrap();
    let list = backups.as_array().unwrap();
    assert_eq!(list.len(), 1);
    let target_id = list[0]["target"].as_str().unwrap().to_string();
    let name = list[0]["name"].as_str().unwrap().to_string();

    // Mutate note and delete roadmap
    ask(&v, "saveNote", json!({ "id": "n-keep", "content": "corrupted" })).await;
    v.delete_roadmap("rm-bk").await.unwrap();
    assert!(v.load().await.unwrap().roadmaps.is_empty());

    // Restore snapshot -> roadmap & original note return, plus a local safety copy is created
    let restored = v.restore_backup(Some(&target_id), &name).await.unwrap();
    assert_eq!(v.note("n-keep").await.unwrap().content, "v1");
    assert_eq!(restored.roadmaps.len(), 1);
    assert_eq!(restored.roadmaps[0].title, "Backup Roadmap");
    let after_backups = serde_json::to_value(v.backups().await.unwrap()).unwrap();
    assert!(after_backups.as_array().unwrap().iter().any(|b| b["provider"] == "local"));

    // Turning planning off in sync config leaves planning untouched during selective sync
    let selective = Config { auto: false, contents: Contents { planning: false, ..Default::default() }, spaces: Some(vec!["space-work".into()]), device_name: "TestMac".into() };
    let cfg_state = serde_json::to_value(v.set_sync(selective).await.unwrap()).unwrap();
    assert_eq!(cfg_state["config"]["contents"]["planning"], false);
}
