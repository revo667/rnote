use rnote_core::{
    Request, Vault,
    import::{Source, read},
};
use serde_json::{Value, json};

async fn vault() -> (Vault, std::path::PathBuf) {
    let dir = std::env::temp_dir().join(format!("rnote-test-{}", uuid::Uuid::new_v4()));
    (Vault::open(&dir).await.unwrap(), dir)
}

async fn ask(v: &Vault, method: &str, params: Value) -> Value {
    let request: Request = serde_json::from_value(json!({ "method": method, "params": params })).unwrap();
    v.handle(request).await.unwrap()
}

async fn note(v: &Vault, id: &str, title: &str, content: &str) -> Value {
    ask(v, "createNote", json!({ "id": id, "spaceId": "space-work", "folderId": null, "title": title, "content": content })).await
}

#[tokio::test]
async fn renaming_keeps_links_and_data_survives_reopening() {
    let (v, dir) = vault().await;
    note(&v, "a", "Işık Planı", "").await;
    note(&v, "b", "Diğer", "bak [[ışık planı|plan]] ve [[Işık Planı]]").await;
    let changes = ask(&v, "renameNote", json!({ "id": "a", "title": "Yeni [Ad]" })).await;
    assert_eq!(changes["notes"].as_array().unwrap().len(), 2);
    let again = note(&v, "c", "yeni ad", "").await;
    assert_eq!(again["notes"][0]["title"], "yeni ad 2");
    drop(v);
    let v = Vault::open(&dir).await.unwrap();
    assert_eq!(v.note("b").await.unwrap().content, "bak [[Yeni Ad|plan]] ve [[Yeni Ad]]");
    assert_eq!(v.backlinks("a").await.unwrap().len(), 1);
}

#[tokio::test]
async fn checkbox_lines_and_tasks_are_one_record() {
    let (v, _) = vault().await;
    let made = note(&v, "a", "N", "- [ ] süt al\n- [ ] ekmek al").await;
    let id = made["tasks"][0]["id"].as_str().unwrap().to_string();
    let title = made["tasks"][0]["title"].as_str().unwrap().to_string();
    ask(&v, "updateTask", json!({ "id": id, "patch": { "dueDate": "2027-01-02", "priority": "high" } })).await;
    let done = ask(&v, "updateTask", json!({ "id": id, "patch": { "completed": true } })).await;
    assert!(done["notes"][0]["content"].as_str().unwrap().contains(&format!("- [x] {title}")));
    let edited = ask(&v, "saveNote", json!({ "id": "a", "content": format!("yeni\n- [ ] başka iş\n- [x] {title} bugün") })).await;
    let tasks = edited["tasks"].as_array().unwrap();
    let kept = tasks.iter().find(|t| t["id"] == id.as_str()).unwrap();
    assert_eq!((kept["dueDate"].as_str(), kept["completed"].as_bool(), kept["position"].as_i64()), (Some("2027-01-02"), Some(true), Some(1)));
    assert_eq!(tasks.len(), 2);
    ask(&v, "saveNote", json!({ "id": "a", "content": "" })).await;
    let back = ask(&v, "saveNote", json!({ "id": "a", "content": format!("- [x] {title} bugün") })).await;
    assert_eq!(back["tasks"][0]["id"], id.as_str());
    let trash = ask(&v, "updateNote", json!({ "id": "a", "patch": { "trashed": true } })).await;
    assert_eq!(trash["tasks"].as_array().unwrap().len(), 0);
    let gone = ask(&v, "purgeNote", json!({ "id": "a" })).await;
    assert_eq!(gone["removed"], json!(["a"]));
}

#[tokio::test]
async fn search_ignores_turkish_marks_and_prefers_exact_text() {
    let (v, _) = vault().await;
    note(&v, "a", "Olcum", "olcum olcum olcum").await;
    note(&v, "b", "Notlar", "yeni ölçüm IŞIĞI").await;
    let hits = ask(&v, "search", json!({ "query": "ölçüm" })).await;
    assert_eq!((hits[0]["id"].as_str(), hits.as_array().unwrap().len()), (Some("b"), 2));
    assert_eq!(ask(&v, "search", json!({ "query": "isigi yen" })).await[0]["id"], "b");
    assert_eq!(ask(&v, "search", json!({ "query": "\"* -" })).await, json!([]));
}

#[tokio::test]
async fn ics_round_trip() {
    let (v, _) = vault().await;
    ask(&v, "savePreferences", json!({ "value": { "timezone": "Europe/Istanbul", "reminderLeadMinutes": 15 } })).await;
    let ics = "BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:x\r\nSUMMARY:Uzun\\, başlık \r\n devam\r\nDTSTART;TZID=America/New_York:20270105T090000\r\nDTEND;TZID=America/New_York:20270105T100000\r\nRRULE:FREQ=WEEKLY;COUNT=3\r\nEXDATE;TZID=America/New_York:20270112T090000\r\nBEGIN:VALARM\r\nDESCRIPTION:no\r\nEND:VALARM\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:d\r\nSUMMARY:Tatil\r\nDTSTART;VALUE=DATE:20270101\r\nDTEND;VALUE=DATE:20270103\r\nEND:VEVENT\r\nEND:VCALENDAR";
    let first = v.import_ics(ics, "space-work").await.unwrap();
    let out = v.export_ics().await.unwrap();
    assert!(out.lines().all(|l| l.len() <= 75));
    let second = v.import_ics(&out, "space-work").await.unwrap();
    for changes in [first, second] {
        let events = changes.events.unwrap();
        assert_eq!(events.len(), 2);
        let x = events.iter().find(|e| e.uid == "x").unwrap();
        assert_eq!(x.title, "Uzun, başlık devam");
        assert_eq!(x.occurrences.iter().map(|o| o.start.as_str()).collect::<Vec<_>>(), ["2027-01-05T17:00", "2027-01-19T17:00"]);
        let d = events.iter().find(|e| e.uid == "d").unwrap();
        assert_eq!((d.all_day, d.end_date.as_str()), (true, "2027-01-02"));
    }
}

#[tokio::test]
async fn reminders_come_once_and_after_a_snooze() {
    let (v, _) = vault().await;
    ask(&v, "savePreferences", json!({ "value": { "timezone": "Europe/Istanbul", "reminderLeadMinutes": 15 } })).await;
    ask(&v, "createTask", json!({ "id": "t", "spaceId": "space-work", "title": "ara", "dueDate": "2027-01-05", "dueTime": "12:00" })).await;
    ask(&v, "saveEvent", json!({ "id": "e", "spaceId": "space-work", "title": "Toplantı", "category": "meeting", "startDate": "2027-01-05", "startTime": "12:05", "endDate": "2027-01-05", "endTime": "13:00", "timezone": "Europe/Istanbul" })).await;
    let at = |t: &str| t.parse().unwrap();
    assert_eq!(v.check_reminders(at("2027-01-05T08:40:00Z")).await.unwrap().0.len(), 0);
    let (found, _) = v.check_reminders(at("2027-01-05T08:51:00Z")).await.unwrap();
    assert_eq!(found.len(), 2);
    assert_eq!(v.check_reminders(at("2027-01-05T08:52:00Z")).await.unwrap().0.len(), 0);
    v.snooze(&found[0].id, at("2027-01-05T08:58:00Z")).await.unwrap();
    assert_eq!(v.check_reminders(at("2027-01-05T08:59:00Z")).await.unwrap().0.len(), 1);
    let (late, _) = v.check_reminders(at("2027-01-06T08:00:00Z")).await.unwrap();
    assert_eq!(late[0].kind, "overdue");
}

#[tokio::test]
async fn markdown_folders_go_in_and_out() {
    let (v, dir) = vault().await;
    let source = dir.join("in/Kitap");
    std::fs::create_dir_all(&source).unwrap();
    std::fs::write(source.join("Bir.md"), "- [ ] oku\n[[İki]]").unwrap();
    std::fs::write(dir.join("in/İki.md"), "metin").unwrap();
    let changes = v.import(read(Source::Folder, &[dir.join("in")]).unwrap(), "space-work").await.unwrap();
    assert_eq!((changes.imported, changes.tasks.unwrap().len()), (Some(2), 1));
    let bir = changes.notes.iter().find(|n| n.title == "Bir").unwrap();
    ask(&v, "addAttachment", json!({ "id": "f1", "noteId": bir.id, "name": "a b.png", "data": "aGk=" })).await;
    ask(&v, "saveNote", json!({ "id": bir.id, "content": "![x](attachment:f1)" })).await;
    let (root, count) = v.export_markdown(&dir).await.unwrap();
    assert_eq!(count, 2);
    assert_eq!(std::fs::read_to_string(root.join("Work/in/Kitap/Bir.md")).unwrap(), "![x](<attachments/a b.png>)");
    assert!(root.join("Work/in/Kitap/attachments/a b.png").exists());
}

#[tokio::test]
async fn spaces_folders_move_trash_restore_and_purge() {
    let (v, dir) = vault().await;
    // Spaces & folders CRUD
    let s = ask(&v, "createSpace", json!({ "id": "space-lab", "name": "Lab", "pattern": "prism" })).await;
    assert!(s["spaces"].as_array().unwrap().iter().any(|x| x["id"] == "space-lab" && x["name"] == "Lab"));
    ask(&v, "renameSpace", json!({ "id": "space-lab", "name": "Research" })).await;
    assert!(v.rename_space("space-lab", "   ").await.is_err());

    let f = ask(&v, "createFolder", json!({ "id": "f1", "spaceId": "space-lab", "name": "Drafts" })).await;
    let inner = ask(&v, "createFolder", json!({ "id": "f2", "spaceId": "space-lab", "parentId": "f1", "name": "Inner" })).await;
    assert!(inner["folders"].as_array().unwrap().iter().any(|f| f["id"] == "f2" && f["parentId"] == "f1"));
    assert!(f["folders"].as_array().unwrap().iter().any(|x| x["id"] == "f1"));
    ask(&v, "renameFolder", json!({ "id": "f1", "name": "Archive" })).await;

    // Create note in space-work with a checkbox task, a standalone linked task, a linked event and an attachment
    let created = note(&v, "n1", "Rapor", "- [ ] kontrol et").await;
    let inline_task_id = created["tasks"][0]["id"].as_str().unwrap().to_string();
    ask(&v, "createTask", json!({ "id": "t-standalone", "spaceId": "space-work", "noteId": "n1", "title": "ek görev" })).await;
    ask(&v, "saveEvent", json!({
        "id": "e-linked", "spaceId": "space-work", "noteId": "n1", "title": "Toplantı", "category": "meeting",
        "startDate": "2027-02-01", "startTime": "10:00", "endDate": "2027-02-01", "endTime": "11:00", "timezone": "UTC"
    })).await;
    ask(&v, "addAttachment", json!({ "id": "att1", "noteId": "n1", "name": "doc.txt", "data": "aGVsbG8=" })).await;
    assert_eq!(ask(&v, "readAttachment", json!({ "id": "att1" })).await, "aGVsbG8=");

    // Moving note to another space & folder updates its inline task's spaceId
    let moved = ask(&v, "updateNote", json!({ "id": "n1", "patch": { "spaceId": "space-lab", "folderId": "f1" } })).await;
    assert_eq!((moved["notes"][0]["spaceId"].as_str(), moved["notes"][0]["folderId"].as_str()), (Some("space-lab"), Some("f1")));
    let moved_inline = moved["tasks"].as_array().unwrap().iter().find(|t| t["id"] == inline_task_id.as_str()).unwrap();
    assert_eq!(moved_inline["spaceId"], "space-lab");

    // Deleting folder moves its notes to top of space
    let del_f = ask(&v, "deleteFolder", json!({ "id": "f1" })).await;
    assert_eq!(del_f["notes"][0]["folderId"], Value::Null);
    assert!(!del_f["folders"].as_array().unwrap().iter().any(|x| x["id"] == "f1"));

    // Purge fails while note is live
    assert!(v.purge_note("n1").await.is_err());

    // Trash note, create another note with same title, then restore -> deduplicated title & tasks restored
    ask(&v, "updateNote", json!({ "id": "n1", "patch": { "trashed": true } })).await;
    assert!(ask(&v, "search", json!({ "query": "kontrol" })).await.as_array().unwrap().is_empty());
    note(&v, "n2", "Rapor", "yeni").await;
    let restored = ask(&v, "updateNote", json!({ "id": "n1", "patch": { "trashed": false } })).await;
    assert_eq!(restored["notes"][0]["title"], "Rapor 2");
    assert!(restored["tasks"].as_array().unwrap().iter().any(|t| t["id"] == inline_task_id.as_str()));
    assert!(!ask(&v, "search", json!({ "query": "kontrol" })).await.as_array().unwrap().is_empty());

    // Trash again and purge -> removes inline task and attachment file, unlinks standalone task & event
    ask(&v, "updateNote", json!({ "id": "n1", "patch": { "trashed": true } })).await;
    let purged = ask(&v, "purgeNote", json!({ "id": "n1" })).await;
    assert_eq!(purged["removed"], json!(["n1"]));
    let tasks = purged["tasks"].as_array().unwrap();
    assert!(!tasks.iter().any(|t| t["id"] == inline_task_id.as_str()));
    let standalone = tasks.iter().find(|t| t["id"] == "t-standalone").unwrap();
    assert_eq!(standalone["noteId"], Value::Null);
    let ev = purged["events"].as_array().unwrap().iter().find(|e| e["id"] == "e-linked").unwrap();
    assert_eq!(ev["noteId"], Value::Null);
    assert!(!dir.join("attachments/att1").exists());
}

#[tokio::test]
async fn daily_note_can_be_trashed_and_replaced_for_the_same_day() {
    let (v, _) = vault().await;
    ask(&v, "createNote", json!({ "id": "d1", "spaceId": "space-personal", "folderId": "folder-daily", "title": "2027-01-10", "content": "eski", "dailyDate": "2027-01-10" })).await;
    ask(&v, "updateNote", json!({ "id": "d1", "patch": { "trashed": true } })).await;
    let second = ask(&v, "createNote", json!({ "id": "d2", "spaceId": "space-personal", "folderId": "folder-daily", "title": "2027-01-10", "content": "yeni", "dailyDate": "2027-01-10" })).await;
    assert_eq!(second["notes"][0]["dailyDate"], "2027-01-10");
    // Restoring old daily note does not fail unique constraint
    let restored = ask(&v, "updateNote", json!({ "id": "d1", "patch": { "trashed": false } })).await;
    assert_eq!(restored["notes"][0]["dailyDate"], Value::Null);
}

#[tokio::test]
async fn task_and_event_validation_deletion_and_timezone_shift() {
    let (v, _) = vault().await;
    // Note-backed task cannot be deleted directly
    let made = note(&v, "n1", "N", "- [ ] satır görevi").await;
    let inline_id = made["tasks"][0]["id"].as_str().unwrap().to_string();
    assert!(v.delete_task(&inline_id).await.is_err());

    // Standalone task CRUD + clearing optional fields with null
    ask(&v, "createTask", json!({ "id": "t1", "spaceId": "space-work", "title": "Standalone", "dueDate": "2027-03-01", "dueTime": "09:30", "durationMinutes": 45 })).await;
    let cleared = ask(&v, "updateTask", json!({ "id": "t1", "patch": { "dueDate": null, "dueTime": null, "durationMinutes": null, "title": "Renamed" } })).await;
    let t1 = cleared["tasks"].as_array().unwrap().iter().find(|t| t["id"] == "t1").unwrap();
    assert_eq!((t1["title"].as_str(), t1["dueDate"].is_null(), t1["dueTime"].is_null(), t1["durationMinutes"].is_null()), (Some("Renamed"), true, true, true));
    let deleted = ask(&v, "deleteTask", json!({ "id": "t1" })).await;
    assert!(!deleted["tasks"].as_array().unwrap().iter().any(|t| t["id"] == "t1"));

    // Invalid task date/time rejected
    assert!(v.create_task(serde_json::from_value(json!({ "id": "bad", "spaceId": "space-work", "title": "x", "dueDate": "2027-99-99" })).unwrap()).await.is_err());
    assert!(v.create_task(serde_json::from_value(json!({ "id": "bad2", "spaceId": "space-work", "title": "x", "dueTime": "25:99" })).unwrap()).await.is_err());

    // Event validation & timezone recalculation
    ask(&v, "savePreferences", json!({ "value": { "timezone": "UTC" } })).await;
    let ev = ask(&v, "saveEvent", json!({
        "id": "e1", "spaceId": "space-work", "title": "Sync", "category": "meeting",
        "startDate": "2027-01-10", "startTime": "10:00", "endDate": "2027-01-10", "endTime": "11:00", "timezone": "UTC"
    })).await;
    assert_eq!(ev["events"][0]["occurrences"][0]["start"], "2027-01-10T10:00");
    // Changing preferences timezone updates event occurrence wall clock times
    let shifted = ask(&v, "savePreferences", json!({ "value": { "timezone": "Europe/Istanbul" } })).await;
    assert_eq!(shifted["events"][0]["occurrences"][0]["start"], "2027-01-10T13:00");
    // End before start rejected for timed event, equal allowed for allDay
    assert!(v.save_event(serde_json::from_value(json!({
        "id": "bad-e", "spaceId": "space-work", "title": "Bad", "category": "meeting",
        "startDate": "2027-01-10", "startTime": "11:00", "endDate": "2027-01-10", "endTime": "10:00", "timezone": "UTC"
    })).unwrap()).await.is_err());
    ask(&v, "saveEvent", json!({
        "id": "e-all", "spaceId": "space-work", "title": "All Day", "category": "personal", "allDay": true,
        "startDate": "2027-01-10", "startTime": "00:00", "endDate": "2027-01-10", "endTime": "00:00", "timezone": "UTC"
    })).await;
    let after_del = ask(&v, "deleteEvent", json!({ "id": "e1" })).await;
    assert!(!after_del["events"].as_array().unwrap().iter().any(|e| e["id"] == "e1"));
}

#[tokio::test]
async fn proposal_read_only_partial_approval_dismiss_and_thread_delete() {
    let (v, _) = vault().await;
    ask(&v, "saveThread", json!({ "id": "th1", "title": "Plan", "agentId": "claude", "modelId": "default", "thinking": "medium" })).await;
    let p1 = rnote_core::chats::Proposal {
        id: "p1".into(),
        message_id: String::new(),
        kind: "create_task".into(),
        title: "Görev 1".into(),
        target_label: "Tasks".into(),
        summary: "s1".into(),
        diff_before: None,
        diff_after: "+ [ ] Görev 1".into(),
        status: "pending".into(),
        payload: rnote_core::chats::Action::CreateTask(serde_json::from_value(json!({ "id": "tk1", "spaceId": "space-work", "title": "Görev 1" })).unwrap()),
    };
    let p2 = rnote_core::chats::Proposal {
        id: "p2".into(),
        message_id: String::new(),
        kind: "create_task".into(),
        title: "Görev 2".into(),
        target_label: "Tasks".into(),
        summary: "s2".into(),
        diff_before: None,
        diff_after: "+ [ ] Görev 2".into(),
        status: "pending".into(),
        payload: rnote_core::chats::Action::CreateTask(serde_json::from_value(json!({ "id": "tk2", "spaceId": "space-work", "title": "Görev 2" })).unwrap()),
    };
    let added = v.add_message(rnote_core::chats::NewMessage {
        thread_id: "th1", role: "assistant", agent_id: "claude", content: "Öneriler",
        mentions: json!([]), trace: vec![], proposals: vec![p1, p2],
    }).await.unwrap();
    let msg_id = added.threads[0].messages[0].id.clone();
    assert_eq!(added.notifications.as_ref().unwrap().len(), 1);

    // Read-only setting blocks approval
    ask(&v, "savePreferences", json!({ "value": { "agentWriteApproval": "read_only" } })).await;
    assert!(v.resolve_proposals(&msg_id, Some("p1"), true).await.is_err());

    // Dismiss still works in read-only, leaves 1 pending so notification remains
    let dismissed = ask(&v, "resolveProposals", json!({ "messageId": msg_id, "proposalId": "p1", "approve": false })).await;
    assert_eq!(dismissed["notifications"].as_array().unwrap().len(), 1);
    assert!(v.tasks().await.unwrap().is_empty());

    // Switching back to always_ask allows approving the remaining proposal and clears notification
    ask(&v, "savePreferences", json!({ "value": { "agentWriteApproval": "always_ask" } })).await;
    let approved = ask(&v, "resolveProposals", json!({ "messageId": msg_id, "proposalId": "p2", "approve": true })).await;
    assert_eq!(approved["notifications"].as_array().unwrap().len(), 0);
    assert_eq!(approved["tasks"].as_array().unwrap().len(), 1);
    assert_eq!(approved["tasks"][0]["id"], "tk2");

    // Deleting thread cleans up its notifications
    v.add_message(rnote_core::chats::NewMessage {
        thread_id: "th1", role: "assistant", agent_id: "claude", content: "Bir daha",
        mentions: json!([]), trace: vec![], proposals: vec![rnote_core::chats::Proposal {
            id: "p3".into(), message_id: String::new(), kind: "create_task".into(), title: "G3".into(), target_label: "Tasks".into(),
            summary: "s".into(), diff_before: None, diff_after: "+".into(), status: "pending".into(),
            payload: rnote_core::chats::Action::CreateTask(serde_json::from_value(json!({ "id": "tk3", "spaceId": "space-work", "title": "G3" })).unwrap()),
        }],
    }).await.unwrap();
    let deleted = ask(&v, "deleteThread", json!({ "id": "th1" })).await;
    assert_eq!(deleted["removed"], json!(["th1"]));
    assert_eq!(deleted["notifications"].as_array().unwrap().len(), 0);
}

#[tokio::test]
async fn looks_of_spaces_and_folders_stay() {
    let (v, dir) = vault().await;
    ask(&v, "createFolder", json!({ "id": "f", "spaceId": "space-work", "name": "Okul" })).await;
    ask(&v, "styleFolder", json!({ "id": "f", "look": { "icon": "school", "color": "amber", "card": true } })).await;
    ask(&v, "styleSpace", json!({ "id": "space-work", "look": { "icon": "work", "color": null } })).await;
    ask(&v, "renameFolder", json!({ "id": "f", "name": "Okul 2" })).await;
    drop(v);
    let all = ask(&Vault::open(&dir).await.unwrap(), "load", Value::Null).await;
    let find = |list: &str, id: &str| all[list].as_array().unwrap().iter().find(|x| x["id"] == id).unwrap().clone();
    let folder = find("folders", "f");
    assert_eq!((&folder["name"], &folder["icon"], &folder["color"], &folder["card"]), (&json!("Okul 2"), &json!("school"), &json!("amber"), &json!(true)));
    assert_eq!((&find("spaces", "space-work")["icon"], &find("folders", "folder-daily")["card"]), (&json!("work"), &json!(false)));
}

#[tokio::test]
async fn folders_move_with_everything_inside() {
    let (v, _) = vault().await;
    for id in ["a", "b", "c"] {
        ask(&v, "createFolder", json!({ "id": id, "spaceId": "space-work", "name": id })).await;
    }
    ask(&v, "moveFolder", json!({ "id": "b", "spaceId": "space-work", "parentId": "a" })).await;
    ask(&v, "createNote", json!({ "id": "n", "spaceId": "space-work", "folderId": "b", "title": "N", "content": "- [ ] iş" })).await;
    assert!(v.move_folder("a", "space-work", Some("b")).await.is_err());
    assert!(v.move_folder("a", "space-work", Some("a")).await.is_err());
    assert!(v.move_folder("a", "space-personal", Some("c")).await.is_err());
    let moved = ask(&v, "moveFolder", json!({ "id": "a", "spaceId": "space-personal", "parentId": null })).await;
    let folder = |id: &str| moved["folders"].as_array().unwrap().iter().find(|f| f["id"] == id).unwrap().clone();
    assert_eq!((&folder("b")["spaceId"], &folder("b")["parentId"], &folder("c")["spaceId"]), (&json!("space-personal"), &json!("a"), &json!("space-work")));
    assert_eq!((&moved["notes"][0]["spaceId"], &moved["notes"][0]["folderId"], &moved["tasks"][0]["spaceId"]), (&json!("space-personal"), &json!("b"), &json!("space-personal")));
}

#[tokio::test]
async fn folders_and_notes_keep_the_order_they_were_given() {
    let (v, _) = vault().await;
    for id in ["a", "b"] {
        ask(&v, "createFolder", json!({ "id": id, "spaceId": "space-work", "name": id })).await;
    }
    note(&v, "n", "N", "").await;
    let before = v.note("n").await.unwrap();
    let done = ask(&v, "arrange", json!({ "order": [{ "kind": "folder", "id": "b" }, { "kind": "note", "id": "n" }, { "kind": "folder", "id": "a" }] })).await;
    let place = |id: &str| done["folders"].as_array().unwrap().iter().find(|f| f["id"] == id).unwrap()["position"].clone();
    assert_eq!((place("b"), &done["notes"][0]["position"], place("a")), (json!(1), &json!(2), json!(3)));
    assert_eq!(v.note("n").await.unwrap().updated_at, before.updated_at);
    // Another home starts without a place
    let moved = ask(&v, "updateNote", json!({ "id": "n", "patch": { "spaceId": "space-work", "folderId": "a" } })).await;
    assert_eq!(moved["notes"][0]["position"], Value::Null);
}

#[tokio::test]
async fn deleting_a_space_moves_what_it_holds() {
    let (v, _) = vault().await;
    ask(&v, "createFolder", json!({ "id": "f", "spaceId": "space-work", "name": "F" })).await;
    note(&v, "top", "Top", "- [ ] iş").await;
    ask(&v, "createNote", json!({ "id": "in", "spaceId": "space-work", "folderId": "f", "title": "In", "content": "" })).await;
    note(&v, "old", "Old", "").await;
    ask(&v, "updateNote", json!({ "id": "old", "patch": { "trashed": true } })).await;
    let event = json!({ "id": "e", "spaceId": "space-work", "noteId": null, "title": "E", "category": "work", "allDay": false, "startDate": "2027-01-02", "startTime": "10:00", "endDate": "2027-01-02", "endTime": "11:00", "timezone": "Europe/Istanbul", "location": null, "notes": null });
    ask(&v, "saveEvent", event).await;
    ask(&v, "arrange", json!({ "order": [{ "kind": "note", "id": "top" }, { "kind": "folder", "id": "f" }] })).await;

    let same: Request = serde_json::from_value(json!({ "method": "deleteSpace", "params": { "id": "space-work", "into": "space-work" } })).unwrap();
    assert!(v.handle(same).await.is_err());
    let lost: Request = serde_json::from_value(json!({ "method": "deleteSpace", "params": { "id": "space-work", "into": "gone" } })).unwrap();
    assert!(v.handle(lost).await.is_err());

    let done = ask(&v, "deleteSpace", json!({ "id": "space-work", "into": "space-personal" })).await;
    assert_eq!(done["spaces"].as_array().unwrap().len(), 1);
    assert_eq!(done["notes"].as_array().unwrap().len(), 3);
    for list in ["notes", "folders", "tasks", "events"] {
        let items = done[list].as_array().unwrap();
        assert!(!items.is_empty() && items.iter().all(|x| x["spaceId"] == "space-personal"), "{list}");
    }
    assert_eq!(v.note("in").await.unwrap().folder_id.as_deref(), Some("f"));
    let place = |id: &str| done["folders"].as_array().unwrap().iter().find(|f| f["id"] == id).unwrap()["position"].as_i64();
    let top = v.note("top").await.unwrap().position;
    assert!(place("folder-daily") < top && top < place("f"));
}
