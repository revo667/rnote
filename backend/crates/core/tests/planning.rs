use rnote_core::{
    Request, Vault,
    planning::roadmap::{Attachment, Milestone, Roadmap, SavedTemplate, Stage, Status},
};
use serde_json::{Value, json};

async fn vault() -> (Vault, std::path::PathBuf) {
    let dir = std::env::temp_dir().join(format!("rnote-planning-{}", uuid::Uuid::new_v4()));
    (Vault::open(&dir).await.unwrap(), dir)
}

async fn ask(v: &Vault, method: &str, params: Value) -> Value {
    let request: Request = serde_json::from_value(json!({ "method": method, "params": params })).unwrap();
    v.handle(request).await.unwrap()
}

fn sample_roadmap(id: &str) -> Roadmap {
    Roadmap {
        id: id.into(),
        space_id: "space-work".into(),
        title: "rnote Development".into(),
        subtitle: Some("Core release".into()),
        description: Some("Build and ship".into()),
        favorite: true,
        template_id: Some("product".into()),
        default_view: Some("timeline".into()),
        scale: Some("month".into()),
        created_at: "2027-01-01T00:00:00.000Z".into(),
        updated_at: "2027-01-01T00:00:00.000Z".into(),
        statuses: vec![
            Status { id: format!("{id}-st-1"), roadmap_id: id.into(), name: "Backlog".into(), kind: "backlog".into(), order: 1, color: None },
            Status { id: format!("{id}-st-2"), roadmap_id: id.into(), name: "In Progress".into(), kind: "active".into(), order: 2, color: None },
            Status { id: format!("{id}-st-3"), roadmap_id: id.into(), name: "Done".into(), kind: "done".into(), order: 3, color: None },
        ],
        stages: vec![
            Stage {
                id: format!("{id}-s1"),
                roadmap_id: id.into(),
                parent_id: None,
                title: "Phase 01 — Research".into(),
                description: "Audit".into(),
                status_id: format!("{id}-st-3"),
                priority: "high".into(),
                start_date: Some("2027-01-01".into()),
                end_date: Some("2027-01-15".into()),
                completed_at: Some("2027-01-14T12:00:00.000Z".into()),
                progress: 100,
                order: 1,
                tags: vec!["research".into()],
                attachments: vec![],
                task_ids: vec![],
                note_ids: vec![],
                dependency_ids: vec![],
            },
            Stage {
                id: format!("{id}-s2"),
                roadmap_id: id.into(),
                parent_id: None,
                title: "Phase 02 — Build".into(),
                description: "Rust + React".into(),
                status_id: format!("{id}-st-2"),
                priority: "urgent".into(),
                start_date: Some("2027-01-16".into()),
                end_date: Some("2027-02-15".into()),
                completed_at: None,
                progress: 40,
                order: 2,
                tags: vec!["rust".into()],
                attachments: vec![],
                task_ids: vec![],
                note_ids: vec![],
                dependency_ids: vec![format!("{id}-s1")],
            },
            Stage {
                id: format!("{id}-s2-sub"),
                roadmap_id: id.into(),
                parent_id: Some(format!("{id}-s2")),
                title: "Backend".into(),
                description: "SQLite".into(),
                status_id: format!("{id}-st-2"),
                priority: "high".into(),
                start_date: Some("2027-01-16".into()),
                end_date: Some("2027-01-31".into()),
                completed_at: None,
                progress: 80,
                order: 3,
                tags: vec![],
                attachments: vec![],
                task_ids: vec![],
                note_ids: vec![],
                dependency_ids: vec![],
            },
        ],
        milestones: vec![Milestone {
            id: format!("{id}-m1"),
            roadmap_id: id.into(),
            stage_id: Some(format!("{id}-s2")),
            title: "First release".into(),
            description: Some("Signed app".into()),
            target_date: "2027-02-20".into(),
            completed_at: None,
            notify_before_days: Some(3),
            note_ids: vec![],
        }],
    }
}

#[tokio::test]
async fn roadmap_persists_across_reopen_with_links_attachments_and_templates() {
    let (v, dir) = vault().await;
    ask(&v, "createNote", json!({ "id": "n1", "spaceId": "space-work", "folderId": null, "title": "Architecture", "content": "Details" })).await;
    ask(&v, "createTask", json!({ "id": "t1", "spaceId": "space-work", "title": "Write migrations" })).await;
    ask(&v, "storeFile", json!({ "id": "rf1", "data": "aGVsbG8=" })).await;

    let mut rm = sample_roadmap("rm-1");
    rm.stages[1].note_ids = vec!["n1".into()];
    rm.stages[1].task_ids = vec!["t1".into()];
    rm.stages[1].attachments = vec![Attachment { id: "rf1".into(), name: "spec.txt".into(), kind: "file".into(), size_label: "5 B".into() }];
    rm.milestones[0].note_ids = vec!["n1".into()];

    let saved = v.save_roadmap(rm.clone(), None).await.unwrap();
    assert_eq!(saved.roadmaps.len(), 1);
    assert_eq!(saved.roadmaps[0].stages[1].dependency_ids, vec!["rm-1-s1"]);
    assert_eq!(saved.roadmaps[0].stages[1].note_ids, vec!["n1"]);
    assert_eq!(saved.roadmaps[0].stages[1].task_ids, vec!["t1"]);
    assert_eq!(saved.roadmaps[0].milestones[0].note_ids, vec!["n1"]);

    // Custom template CRUD
    let tpl = SavedTemplate { id: "tpl-1".into(), space_id: "space-work".into(), template: json!({ "id": "tpl-1", "name": "My Cycle" }) };
    let t_saved = v.save_roadmap_template(tpl).await.unwrap();
    assert_eq!(t_saved.roadmap_templates.unwrap().len(), 1);

    // Reopen from disk and verify everything survived
    drop(v);
    let v = Vault::open(&dir).await.unwrap();
    let loaded = v.load().await.unwrap();
    assert_eq!(loaded.roadmaps.len(), 1);
    let got = &loaded.roadmaps[0];
    assert_eq!(got.title, "rnote Development");
    assert_eq!(got.statuses.len(), 3);
    assert_eq!(got.stages.len(), 3);
    assert_eq!(got.stages[2].parent_id.as_deref(), Some("rm-1-s2"));
    assert_eq!(got.stages[1].dependency_ids, vec!["rm-1-s1"]);
    assert_eq!(got.stages[1].note_ids, vec!["n1"]);
    assert_eq!(got.stages[1].task_ids, vec!["t1"]);
    assert_eq!(got.milestones[0].note_ids, vec!["n1"]);
    assert_eq!(loaded.roadmap_templates.unwrap().len(), 1);

    // Milestone reminder fires 3 days before target_date (2027-02-20 -> 2027-02-17)
    let (early, _) = v.check_reminders("2027-02-16T08:00:00Z".parse().unwrap()).await.unwrap();
    assert!(early.is_empty());
    let (due, _) = v.check_reminders("2027-02-17T10:00:00Z".parse().unwrap()).await.unwrap();
    assert_eq!(due.len(), 1);
    assert_eq!((due[0].target_view.as_str(), due[0].target_id.as_deref()), ("planning", Some("rm-1")));
    assert!(due[0].title.contains("First release"));

    // Deleting roadmap removes its file & notification, but keeps linked note and task intact
    assert!(dir.join("attachments/rf1").exists());
    let deleted = v.delete_roadmap("rm-1").await.unwrap();
    assert_eq!(deleted.removed, vec!["rm-1"]);
    assert!(deleted.notifications.unwrap().is_empty());
    assert!(!dir.join("attachments/rf1").exists());
    assert_eq!(v.note("n1").await.unwrap().title, "Architecture");
    assert_eq!(v.tasks().await.unwrap().len(), 1);

    let after_tpl = v.delete_roadmap_template("tpl-1").await.unwrap();
    assert!(after_tpl.roadmap_templates.unwrap().is_empty());
}

#[tokio::test]
async fn roadmap_check_rejects_cycles_bad_dates_and_missing_refs() {
    let mut rm = sample_roadmap("rm-bad");
    assert!(rm.check().is_ok());

    // Direct dependency cycle: s1 depends on s2 while s2 depends on s1
    rm.stages[0].dependency_ids = vec!["rm-bad-s2".into()];
    assert!(rm.check().is_err());

    // Transitive 3-node dependency cycle: s1 -> s2-sub -> s2 -> s1
    rm.stages[0].dependency_ids = vec!["rm-bad-s2-sub".into()];
    rm.stages[2].dependency_ids = vec!["rm-bad-s2".into()];
    assert!(rm.check().is_err());

    // Parent cycle: s2 parent is its own child s2-sub
    let mut parent_cycle = sample_roadmap("rm-p");
    parent_cycle.stages[1].parent_id = Some("rm-p-s2-sub".into());
    assert!(parent_cycle.check().is_err());

    // End date before start date
    let mut bad_dates = sample_roadmap("rm-d");
    bad_dates.stages[0].start_date = Some("2027-02-10".into());
    bad_dates.stages[0].end_date = Some("2027-02-01".into());
    assert!(bad_dates.check().is_err());

    // Empty statuses
    let mut no_status = sample_roadmap("rm-ns");
    no_status.statuses.clear();
    assert!(no_status.check().is_err());

    // Milestone referencing unknown stage
    let mut bad_ms = sample_roadmap("rm-ms");
    bad_ms.milestones[0].stage_id = Some("does-not-exist".into());
    assert!(bad_ms.check().is_err());
}

#[tokio::test]
async fn all_six_planning_templates_persist_and_trigger_exam_reminders() {
    let (v, dir) = vault().await;
    let ts = "2027-01-01T00:00:00.000Z";
    // Save plans for all 6 non-roadmap templates plus child records
    ask(&v, "changeRecords", json!({
        "save": [
            { "table": "plans", "record": { "id": "p-mind", "spaceId": "space-work", "template": "mindnotes", "title": "Ideas", "favorite": false, "settings": {}, "createdAt": ts, "updatedAt": ts } },
            { "table": "mind_cards", "record": { "id": "mc1", "planId": "p-mind", "content": "Card A", "x": 20.0, "y": 40.0, "width": 200.0, "height": 100.0, "color": null, "tags": ["idea"], "noteId": null, "taskId": null, "eventId": null, "createdAt": ts, "updatedAt": ts } },
            { "table": "mind_cards", "record": { "id": "mc2", "planId": "p-mind", "content": "Card B", "x": 300.0, "y": 40.0, "width": 200.0, "height": 100.0, "color": null, "tags": [], "noteId": null, "taskId": null, "eventId": null, "createdAt": ts, "updatedAt": ts } },
            { "table": "mind_edges", "record": { "id": "me1", "planId": "p-mind", "sourceId": "mc1", "targetId": "mc2", "label": "leads to" } },

            { "table": "plans", "record": { "id": "p-sport", "spaceId": "space-personal", "template": "sport", "title": "Training", "favorite": false, "settings": {}, "createdAt": ts, "updatedAt": ts } },
            { "table": "workouts", "record": { "id": "w1", "planId": "p-sport", "date": "2027-01-10", "title": "Upper body", "duration": 60, "status": "done", "taskId": null } },
            { "table": "meals", "record": { "id": "meal1", "planId": "p-sport", "date": "2027-01-10", "mealType": "lunch", "name": "Chicken bowl", "calories": 650, "protein": 48.0, "carbs": 55.0, "fat": 18.0 } },

            { "table": "plans", "record": { "id": "p-acad", "spaceId": "space-work", "template": "academic", "title": "Spring Term", "favorite": true, "settings": {}, "createdAt": ts, "updatedAt": ts } },
            { "table": "courses", "record": { "id": "c1", "planId": "p-acad", "name": "Algorithms", "term": "Spring", "grade": "", "color": null, "icon": null, "noteIds": [], "taskIds": [] } },
            { "table": "exams", "record": { "id": "ex1", "courseId": "c1", "title": "Midterm", "date": "2027-03-10", "time": "14:00", "topics": "Graphs", "result": "", "reminder": 2 } },

            { "table": "plans", "record": { "id": "p-habit", "spaceId": "space-personal", "template": "habit", "title": "Daily Habits", "favorite": false, "settings": {}, "createdAt": ts, "updatedAt": ts } },
            { "table": "habits", "record": { "id": "h1", "planId": "p-habit", "title": "Read 20m", "color": null, "schedule": [1, 2, 3, 4, 5], "position": 1, "startDate": "2027-01-01", "archivedAt": null } },
            { "table": "habit_entries", "record": { "id": "h1:2027-01-04", "habitId": "h1", "date": "2027-01-04", "completed": true, "value": null } },

            { "table": "plans", "record": { "id": "p-goals", "spaceId": "space-work", "template": "goals", "title": "2027 Goals", "favorite": false, "settings": {}, "createdAt": ts, "updatedAt": ts } },
            { "table": "goals", "record": { "id": "g1", "planId": "p-goals", "parentId": null, "title": "Ship rnote", "description": "", "startDate": "2027-01-01", "dueDate": "2027-06-01", "priority": "high", "status": "active", "progress": 25, "auto": true, "noteIds": [], "taskIds": [], "position": 1, "completedAt": null } },

            { "table": "plans", "record": { "id": "p-read", "spaceId": "space-personal", "template": "reading", "title": "Reading List", "favorite": false, "settings": {}, "createdAt": ts, "updatedAt": ts } },
            { "table": "books", "record": { "id": "b1", "planId": "p-read", "title": "Designing Data-Intensive Applications", "author": "Kleppmann", "cover": null, "pagesTotal": 600, "pagesCurrent": 150, "status": "reading", "rating": 5, "startedAt": "2027-01-01", "finishedAt": null, "noteId": null, "createdAt": ts } }
        ],
        "delete": []
    })).await;

    // Exam reminder triggers 2 days before 2027-03-10
    let (exam_alerts, _) = v.check_reminders("2027-03-08T10:00:00Z".parse().unwrap()).await.unwrap();
    assert_eq!(exam_alerts.len(), 1);
    assert!(exam_alerts[0].title.contains("Midterm"));
    assert_eq!(exam_alerts[0].target_id.as_deref(), Some("p-acad"));

    // describe_plan works for AI context
    let summary = v.describe_plan("p-mind", &Default::default()).await.unwrap().unwrap();
    assert!(summary.contains("Card A") && summary.contains("leads to"));

    // Reopen vault -> all 6 plans and Mindnotes card coordinates survive
    drop(v);
    let v = Vault::open(&dir).await.unwrap();
    let loaded = v.load().await.unwrap();
    assert_eq!(loaded.records["plans"].len(), 6);
    assert_eq!(loaded.records["mind_cards"][0]["x"], 20.0);
    assert_eq!(loaded.records["mind_cards"][0]["y"], 40.0);
    assert_eq!(loaded.records["mind_edges"].len(), 1);
    assert_eq!(loaded.records["workouts"].len(), 1);
    assert_eq!(loaded.records["courses"].len(), 1);
    assert_eq!(loaded.records["habits"].len(), 1);
    assert_eq!(loaded.records["goals"].len(), 1);
    assert_eq!(loaded.records["books"].len(), 1);
}
