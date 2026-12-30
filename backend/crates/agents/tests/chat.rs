//! Runs whole chats against small scripts that speak the protocols of the CLIs.

use rnote_agents::{Agents, Prompt, Update};
use rnote_core::{Request, Vault};
use serde_json::{Value, json};
use std::{os::unix::fs::PermissionsExt, path::Path, sync::Mutex};

const CLAUDE: &str = r#"
import sys, json
def out(m): print(json.dumps(m), flush=True)
turns = 0
if "--resume" in sys.argv and "gone" in open("mode").read(): sys.exit("No conversation found")
for line in sys.stdin:
    m = json.loads(line)
    if m["type"] == "control_request" and m["request"]["subtype"] == "initialize":
        out({"type":"control_response","response":{"subtype":"success","request_id":m["request_id"],"response":{"models":[{"value":"default","resolvedModel":"x"},{"value":"m1","displayName":"M1","resolvedModel":"x","supportsEffort":True}]}}})
    elif m["type"] == "control_request":
        out({"type":"result","subtype":"error_during_execution","is_error":True})
    else:
        turns += 1
        open("log", "a").write(json.dumps(m["message"]["content"][0]["text"]) + "\n")
        out({"type":"system","subtype":"init","session_id":"s1"})
        if "wait" in m["message"]["content"][0]["text"].split("\n")[-1]:
            out({"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":"part"}}})
            continue
        calls = [{"tool":"read_note","note":"Plan"},{"tool":"read_note","note":"Secret"}] if turns == 1 else [{"tool":"update_note","note":"plan","append":"- [ ] new"},{"tool":"create_task","title":"T","due_date":"2027-01-01"}]
        text = "Turn %d.\n```rnote\n%s\n```" % (turns, json.dumps({"calls": calls}))
        out({"type":"stream_event","event":{"type":"message_start","message":{"id":"m%d" % turns}}})
        for c in [text[:12], text[12:]]:
            out({"type":"stream_event","event":{"type":"content_block_delta","delta":{"type":"text_delta","text":c}}})
        out({"type":"assistant","message":{"id":"m%d" % turns,"content":[{"type":"text","text":text}]}})
        out({"type":"result","subtype":"success","is_error":False})
"#;

const CODEX: &str = r#"
import sys, json
def out(m): print(json.dumps(m), flush=True)
for line in sys.stdin:
    m = json.loads(line)
    r = {"initialize":{},"model/list":{"data":[{"id":"g","model":"g","isDefault":True}]},"account/read":{"account":{}},"thread/start":{"thread":{"id":"t"}},"turn/start":{"turn":{"id":"u"}}}.get(m.get("method"))
    if r is not None: out({"id":m["id"],"result":r})
    if m.get("method") == "turn/start":
        out({"method":"turn/started","params":{"turn":{"id":"u"}}})
        out({"id":"q","method":"item/commandExecution/requestApproval","params":{}})
    if m.get("id") == "q":
        out({"method":"item/agentMessage/delta","params":{"itemId":"i","delta":m["result"]["decision"]}})
        out({"method":"turn/completed","params":{"turn":{"status":"completed"}}})
"#;

const ACP: &str = r#"
import sys, json
def out(m): print(json.dumps({"jsonrpc":"2.0", **m}), flush=True)
ask = None
for line in sys.stdin:
    m = json.loads(line)
    r = {"initialize":{"agentCapabilities":{}},"session/new":{"sessionId":"a","models":{"currentModelId":"x","availableModels":[{"modelId":"x","name":"X"}]}}}.get(m.get("method"))
    if r is not None: out({"id":m["id"],"result":r})
    if m.get("method") == "session/prompt":
        ask = m["id"]
        out({"id":"p","method":"session/request_permission","params":{"options":[{"optionId":"no","kind":"reject_once"}]}})
    if m.get("id") == "p":
        out({"method":"session/update","params":{"update":{"sessionUpdate":"agent_message_chunk","content":{"type":"text","text":m["result"]["outcome"]["optionId"]}}}})
        out({"id":ask,"result":{"stopReason":"end_turn"}})
"#;

async fn ask(v: &Vault, method: &str, params: Value) -> Value {
    let request: Request = serde_json::from_value(json!({ "method": method, "params": params })).unwrap();
    v.handle(request).await.unwrap()
}

async fn setup(agent: &str, script: &str) -> (Vault, Agents, std::path::PathBuf) {
    let dir = std::env::temp_dir().join(format!("rnote-agents-{}", uuid::Uuid::new_v4()));
    let v = Vault::open(&dir).await.unwrap();
    let work = dir.join("work");
    std::fs::create_dir_all(&work).unwrap();
    std::fs::write(work.join("mode"), "").unwrap();
    let bin = dir.join("fake");
    std::fs::write(&bin, format!("#!/usr/bin/env python3\n{script}")).unwrap();
    std::fs::set_permissions(&bin, std::fs::Permissions::from_mode(0o755)).unwrap();
    ask(&v, "saveSetting", json!({ "key": "agentPaths", "value": { agent: bin } })).await;
    ask(&v, "saveThread", json!({ "id": "c", "title": "New chat", "agentId": agent, "modelId": "", "thinking": "medium" })).await;
    (v, Agents::new(work.clone()), work)
}

fn prompt(text: &str, mentions: Value) -> Prompt {
    serde_json::from_value(json!({ "threadId": "c", "spaceId": "space-work", "text": text, "mentions": mentions })).unwrap()
}

fn sent(work: &Path) -> Vec<String> {
    std::fs::read_to_string(work.join("log")).unwrap().lines().map(|l| serde_json::from_str(l).unwrap()).collect()
}

#[tokio::test]
async fn claude_reads_proposes_and_writes_after_approval() {
    let (v, agents, work) = setup("claude", CLAUDE).await;
    for (id, title, content) in [("n", "Plan", "first"), ("s", "Secret", "hidden words")] {
        ask(&v, "createNote", json!({ "id": id, "spaceId": "space-work", "folderId": null, "title": title, "content": content })).await;
    }
    ask(&v, "updateNote", json!({ "id": "s", "patch": { "trashed": true } })).await;
    let shown = Mutex::new(Vec::new());
    let on = |u: Update| if let Update::Text { text, .. } = u { shown.lock().unwrap().push(text) };
    agents.send(&v, prompt("do it", json!([{ "kind": "note", "id": "n", "label": "Plan" }])), on).await.unwrap();
    let t = v.thread("c").await.unwrap();
    assert_eq!((t.title.as_str(), t.messages.len()), ("do it", 2));
    let m = &t.messages[1];
    assert_eq!(m.content, "Turn 1.\n\nTurn 2.");
    assert!(shown.lock().unwrap().iter().all(|s| !s.contains('`')));
    let log = sent(&work);
    assert!(log[0].contains("first") && log[1].contains("There is no note “Secret”") && !log.concat().contains("hidden words"));
    assert_eq!(m.proposals.len(), 2);
    assert_eq!(v.note("n").await.unwrap().content, "first");
    let done = ask(&v, "resolveProposals", json!({ "messageId": m.id, "proposalId": null, "approve": true })).await;
    assert_eq!(done["notes"][0]["content"], "first\n\n- [ ] new");
    assert_eq!((done["tasks"].as_array().unwrap().len(), done["notifications"].as_array().unwrap().len()), (2, 0));

    // A lost session starts over with the history
    std::fs::write(work.join("mode"), "gone").unwrap();
    agents.send(&v, prompt("again", json!([])), |_| {}).await.unwrap();
    assert!(sent(&work)[2].contains("<chat>") && sent(&work)[2].contains("Turn 1."));

    // The note changed after the agent read it
    let m = v.thread("c").await.unwrap().messages.pop().unwrap();
    ask(&v, "saveNote", json!({ "id": "n", "content": "mine" })).await;
    assert!(v.resolve_proposals(&m.id, None, true).await.is_err());
    assert_eq!(v.note("n").await.unwrap().content, "mine");
}

#[tokio::test]
async fn a_running_answer_can_be_stopped() {
    let (v, agents, _) = setup("claude", CLAUDE).await;
    let on = |u: Update| if matches!(u, Update::Text { .. }) { agents.stop("c") };
    agents.send(&v, prompt("wait", json!([])), on).await.unwrap();
    let m = v.thread("c").await.unwrap().messages.pop().unwrap();
    assert_eq!((m.content.as_str(), m.trace.len()), ("part", 1));
}

#[tokio::test]
async fn codex_and_acp_requests_are_refused() {
    for (agent, script, answer) in [("codex", CODEX, "decline"), ("agy", ACP, "no")] {
        let (v, agents, _) = setup(agent, script).await;
        agents.send(&v, prompt("hi", json!([])), |_| {}).await.unwrap();
        assert_eq!(v.thread("c").await.unwrap().messages[1].content, answer);
    }
}

#[tokio::test]
async fn a_cli_that_fails_says_why() {
    let (v, agents, _) = setup("copilot", "import sys; sys.exit('Please log in first')").await;
    agents.send(&v, prompt("hi", json!([])), |_| {}).await.unwrap();
    assert!(v.thread("c").await.unwrap().messages[1].content.contains("Please log in first"));
}

const TOOLS_CHECK: &str = r#"
import sys, json
def out(m): print(json.dumps(m), flush=True)
turns = 0
for line in sys.stdin:
    m = json.loads(line)
    if m["type"] == "control_request" and m["request"]["subtype"] == "initialize":
        out({"type":"control_response","response":{"subtype":"success","request_id":m["request_id"],"response":{"models":[{"value":"m1","displayName":"M1","supportsEffort":False}]}}})
    else:
        turns += 1
        open("log", "a").write(json.dumps(m["message"]["content"][0]["text"]) + "\n")
        out({"type":"system","subtype":"init","session_id":"s2"})
        if turns == 1:
            calls = [
                {"tool":"search_notes","query":"plan"},
                {"tool":"get_backlinks","note":"Plan"},
                {"tool":"list_tasks"},
                {"tool":"get_calendar","from":"2027-01-01","to":"2027-01-31"},
            ]
        elif turns == 2:
            calls = [
                {"tool":"create_note","title":"Özet","content":"İçerik"},
                {"tool":"create_event","title":"Toplantı","date":"2027-01-15","start_time":"10:00","end_time":"11:00"},
                {"tool":"update_note","note":"Plan","replace":[{"find":"eski","with":"yeni"}]},
            ]
        else:
            out({"type":"assistant","message":{"id":"m%d" % turns,"content":[{"type":"text","text":"Tamam."}]}})
            out({"type":"result","subtype":"success","is_error":False})
            continue
        text = "Adım %d.\n```rnote\n%s\n```" % (turns, json.dumps({"calls": calls}))
        out({"type":"assistant","message":{"id":"m%d" % turns,"content":[{"type":"text","text":text}]}})
        out({"type":"result","subtype":"success","is_error":False})
"#;

#[tokio::test]
async fn agent_tools_enforce_scope_and_read_only_mode() {
    let (v, agents, work) = setup("claude", TOOLS_CHECK).await;
    ask(&v, "createNote", json!({ "id": "n1", "spaceId": "space-work", "folderId": null, "title": "Plan", "content": "eski metin" })).await;
    ask(&v, "createNote", json!({ "id": "n2", "spaceId": "space-work", "folderId": null, "title": "Kaynak", "content": "bkz [[Plan]]" })).await;
    ask(&v, "createTask", json!({ "id": "t1", "spaceId": "space-work", "title": "Açık görev" })).await;
    ask(&v, "saveEvent", json!({
        "id": "e1", "spaceId": "space-work", "title": "Randevu", "category": "meeting",
        "startDate": "2027-01-12", "startTime": "09:00", "endDate": "2027-01-12", "endTime": "10:00", "timezone": "UTC"
    })).await;

    // Grant all notes, tasks and calendar -> reads succeed and 3 proposals are staged
    let all_mentions = json!([
        { "kind": "note", "id": "all", "label": "All notes" },
        { "kind": "task", "id": "all", "label": "All open tasks" },
        { "kind": "event", "id": "all", "label": "Whole calendar" }
    ]);
    agents.send(&v, prompt("incele", all_mentions), |_| {}).await.unwrap();
    let log = sent(&work);
    assert!(log[1].contains("Kaynak") && log[1].contains("Açık görev") && log[1].contains("Randevu"));
    let msg = v.thread("c").await.unwrap().messages.pop().unwrap();
    assert_eq!(msg.proposals.len(), 3);

    // Approve all proposals -> note created, event created, Plan updated
    let done = ask(&v, "resolveProposals", json!({ "messageId": msg.id, "proposalId": null, "approve": true })).await;
    assert_eq!(v.note("n1").await.unwrap().content, "yeni metin");
    assert!(done["notes"].as_array().unwrap().iter().any(|n| n["title"] == "Özet"));
    assert!(done["events"].as_array().unwrap().iter().any(|e| e["title"] == "Toplantı"));

    // In read_only mode, writing tools produce errors instead of proposals
    ask(&v, "savePreferences", json!({ "value": { "agentWriteApproval": "read_only" } })).await;
    ask(&v, "saveThread", json!({ "id": "c-ro", "title": "RO", "agentId": "claude", "modelId": "", "thinking": "medium" })).await;
    let ro_prompt: Prompt = serde_json::from_value(json!({ "threadId": "c-ro", "spaceId": "space-work", "text": "yaz", "mentions": [{ "kind": "note", "id": "n1", "label": "Plan" }] })).unwrap();
    // Script emits write calls on turn 2; on turn 2 tools.run returns read-only error -> no proposals created
    let _ = agents.send(&v, ro_prompt, |_| {}).await;
    let ro_msg = v.thread("c-ro").await.unwrap().messages.pop().unwrap();
    assert!(ro_msg.proposals.is_empty());
}

const ROADMAP_AGENT: &str = r#"
import sys, json
def out(m): print(json.dumps(m), flush=True)
for line in sys.stdin:
    m = json.loads(line)
    if m["type"] == "control_request" and m["request"]["subtype"] == "initialize":
        out({"type":"control_response","response":{"subtype":"success","request_id":m["request_id"],"response":{"models":[{"value":"m1","displayName":"M1","supportsEffort":False}]}}})
    else:
        open("log", "a").write(json.dumps(m["message"]["content"][0]["text"]) + "\n")
        out({"type":"system","subtype":"init","session_id":"s-rm"})
        calls = [{
            "tool": "create_roadmap",
            "title": "Rust 90-Day Plan",
            "summary": "Learn Rust step by step",
            "stages": [
                {"title": "Foundations", "start_date": "2027-01-01", "end_date": "2027-01-21", "notes": ["Rust Notes"], "tasks": ["Read chapters 1-6"]},
                {"title": "SQLite Project", "start_date": "2027-01-22", "end_date": "2027-02-28", "depends_on": ["Foundations"], "stages": [{"title": "Schema", "tasks": ["Design tables"]}]}
            ],
            "milestones": [{"title": "First CLI shipped", "date": "2027-02-28", "stage": "SQLite Project"}]
        }]
        text = "Taslak hazır.\n```rnote\n%s\n```" % json.dumps({"calls": calls})
        out({"type":"assistant","message":{"id":"m-rm","content":[{"type":"text","text":text}]}})
        out({"type":"result","subtype":"success","is_error":False})
"#;

#[tokio::test]
async fn agent_proposes_roadmap_draft_and_writes_only_after_approval() {
    let (v, agents, work) = setup("claude", ROADMAP_AGENT).await;
    ask(&v, "createNote", json!({ "id": "n-rust", "spaceId": "space-work", "folderId": null, "title": "Rust Notes", "content": "ownership & traits" })).await;

    agents
        .send(&v, prompt("90 günlük Rust roadmap oluştur", json!([{ "kind": "note", "id": "n-rust", "label": "Rust Notes" }])), |_| {})
        .await
        .unwrap();

    // Nothing written to roadmaps or tasks before user approval
    assert!(v.load().await.unwrap().roadmaps.is_empty());
    assert!(v.tasks().await.unwrap().is_empty());

    let msg = v.thread("c").await.unwrap().messages.pop().unwrap();
    assert_eq!(msg.proposals.len(), 1);
    assert_eq!(msg.proposals[0].kind, "create_roadmap");

    // Approve -> roadmap with 3 stages, dependency, milestone, linked note, and 2 tasks are saved
    let done = ask(&v, "resolveProposals", json!({ "messageId": msg.id, "proposalId": null, "approve": true })).await;
    let rm = &done["roadmaps"][0];
    assert_eq!(rm["title"], "Rust 90-Day Plan");
    assert_eq!(rm["stages"].as_array().unwrap().len(), 3);
    assert_eq!(rm["milestones"].as_array().unwrap().len(), 1);
    assert_eq!(done["tasks"].as_array().unwrap().len(), 2);

    // Passing @plan mention shares the roadmap text with the agent
    let rm_id = rm["id"].as_str().unwrap().to_string();
    agents
        .send(&v, prompt("planı incele", json!([{ "kind": "plan", "id": rm_id, "label": "Rust 90-Day Plan" }])), |_| {})
        .await
        .unwrap();
    let log = sent(&work);
    assert!(log.last().unwrap().contains("Rust 90-Day Plan") && log.last().unwrap().contains("First CLI shipped"));
}

/// Answers with the blocks of calls in the file “calls”, one for each turn, then with a last word
const SCRIPTED: &str = r#"
import sys, json
def out(m): print(json.dumps(m), flush=True)
turns = 0
for line in sys.stdin:
    m = json.loads(line)
    if m["type"] == "control_request":
        out({"type":"control_response","response":{"subtype":"success","request_id":m["request_id"],"response":{"models":[]}}})
        continue
    open("log", "a").write(json.dumps(m["message"]["content"][0]["text"]) + "\n")
    blocks = json.load(open("calls"))
    text = "```rnote\n%s\n```" % json.dumps({"calls": blocks[turns]}) if turns < len(blocks) else "Done."
    turns += 1
    out({"type":"system","subtype":"init","session_id":"s3"})
    out({"type":"assistant","message":{"id":"m%d" % turns,"content":[{"type":"text","text":text}]}})
    out({"type":"result","subtype":"success","is_error":False})
"#;

/// Sends one message that attaches nothing and gives back the proposals
async fn run(v: &Vault, agents: &Agents, work: &Path, blocks: Value) -> (String, Vec<rnote_core::chats::Proposal>) {
    std::fs::write(work.join("calls"), blocks.to_string()).unwrap();
    let _ = std::fs::remove_file(work.join("log"));
    agents.send(v, prompt("go", json!([])), |_| {}).await.unwrap();
    let m = v.thread("c").await.unwrap().messages.pop().unwrap();
    println!("{:?}", m.trace);
    (m.id, m.proposals)
}

async fn approve(v: &Vault, message: &str) -> Value {
    ask(v, "resolveProposals", json!({ "messageId": message, "proposalId": null, "approve": true })).await
}

#[tokio::test]
async fn every_note_can_be_read_without_attaching_it() {
    let (v, agents, work) = setup("claude", SCRIPTED).await;
    ask(&v, "createNote", json!({ "id": "a", "spaceId": "space-work", "folderId": null, "title": "Alpha", "content": "needle [[Beta]]" })).await;
    ask(&v, "createNote", json!({ "id": "b", "spaceId": "space-work", "folderId": null, "title": "Beta", "content": "old" })).await;
    ask(&v, "createTask", json!({ "id": "t", "spaceId": "space-work", "title": "Private task" })).await;
    let blocks = json!([
        [{ "tool": "list_notes" }, { "tool": "search_notes", "query": "needle" }, { "tool": "read_note", "note": "Beta" }, { "tool": "get_backlinks", "note": "Beta" }, { "tool": "list_tasks" }],
        [{ "tool": "update_note", "note": "Beta", "append": "new" }]
    ]);
    let (id, proposals) = run(&v, &agents, &work, blocks).await;
    let log = sent(&work);
    assert!(log[1].contains("Alpha") && log[1].contains("needle") && log[1].contains("old"));
    assert!(log[1].contains("No tasks were shared") && !log.concat().contains("Private task"));
    assert_eq!(proposals.len(), 1);
    approve(&v, &id).await;
    assert_eq!(v.note("b").await.unwrap().content, "old\n\nnew");
}

#[tokio::test]
async fn agents_create_and_change_plans_of_every_kind() {
    let (v, agents, work) = setup("claude", SCRIPTED).await;
    ask(&v, "createNote", json!({ "id": "n", "spaceId": "space-work", "folderId": null, "title": "Lecture", "content": "" })).await;
    let blocks = json!([[
        { "tool": "create_plan", "kind": "sport", "title": "Strength", "targets": { "calories": 2500, "protein": 150 }, "add": {
            "workouts": [
                { "date": "2027-01-04", "title": "Push", "duration": 60, "exercise_sets": [{ "exercise": "Bench", "sets": 3, "repetitions": 8, "weight": 60 }, { "exercise": "Dips", "repetitions": 10 }] },
                { "date": "2027-01-05", "title": "Rest", "status": "rest" }
            ],
            "meals": [{ "date": "2027-01-04", "meal_type": "lunch", "name": "Chicken", "calories": 600, "protein": 45.5 }],
            "sport_daily": [{ "date": "2027-01-04", "weight": 80 }]
        } },
        { "tool": "create_plan", "kind": "academic", "title": "Spring", "daily_minutes": 90, "add": { "courses": [{ "name": "Physics", "notes": ["Lecture"], "course_topics": [{ "title": "Optics" }], "course_schedule": [{ "weekday": 1, "start_time": "09:00", "end_time": "10:30" }], "exams": [{ "title": "Midterm", "date": "2027-03-01", "reminder": 7 }], "study_sessions": [{ "date": "2027-01-02", "duration": 25 }] }] } },
        { "tool": "create_plan", "kind": "habit", "title": "Habits", "add": { "habits": [{ "title": "Read", "schedule": [1, 3], "habit_entries": [{ "date": "2027-01-04" }] }] } },
        { "tool": "create_plan", "kind": "goals", "title": "Year", "add": { "goals": [{ "title": "Run", "goals": [{ "title": "5k", "progress": 40 }], "goal_milestones": [{ "title": "First race", "due_date": "2027-05-01" }] }] } },
        { "tool": "create_plan", "kind": "reading", "title": "Books", "add": { "books": [{ "title": "Dune", "pages_total": 600, "status": "finished", "book_quotes": [{ "content": "Fear", "page": 8 }], "reading_entries": [{ "date": "2027-01-01", "pages_read": 30 }] }] } },
        { "tool": "create_plan", "kind": "mindnotes", "title": "Ideas", "add": { "mind_cards": [{ "content": "Root", "ref": "r" }, { "content": "Leaf" }, { "content": "Leaf two", "tags": ["x"] }], "mind_edges": [{ "from": "r", "to": "Leaf", "label": "to" }, { "from": "Root", "to": "Leaf two" }] } }
    ]]);
    let (id, proposals) = run(&v, &agents, &work, blocks).await;
    assert_eq!(sent(&work).len(), 1, "no call may fail");
    assert_eq!(proposals.len(), 6);
    for p in &proposals {
        println!("{} | {} | {}\n{}\n", p.title, p.target_label, p.summary, p.diff_after);
    }
    assert!(proposals[0].diff_after.contains("Bench") && proposals[0].diff_after.contains("×3"));
    assert!(v.load().await.unwrap().records["plans"].is_empty());
    let done = approve(&v, &id).await;
    let rows = &done["records"];
    assert_eq!(rows["plans"].as_array().unwrap().len(), 6);
    assert_eq!(rows["exercise_sets"].as_array().unwrap().len(), 4);
    let plan = |title: &str| rows["plans"].as_array().unwrap().iter().find(|p| p["title"] == title).unwrap().clone();
    assert_eq!(plan("Strength")["settings"]["targets"]["calories"], 2500);
    assert_eq!(plan("Spring")["settings"]["dailyMinutes"], 90);
    assert_eq!(rows["courses"][0]["noteIds"], json!(["n"]));
    assert_eq!(rows["books"][0]["pagesCurrent"], 600);
    assert_eq!(rows["sport_daily"][0]["id"], format!("{}:2027-01-04", plan("Strength")["id"].as_str().unwrap()));
    let goals = rows["goals"].as_array().unwrap();
    assert!(goals[1]["parentId"] == goals[0]["id"] && goals[1]["auto"] == false && goals[0]["auto"] == true);
    let cards = rows["mind_cards"].as_array().unwrap();
    assert!(cards[0]["x"] != cards[1]["x"] && cards[1]["x"] == cards[2]["x"] && cards[1]["y"] != cards[2]["y"]);

    // Changing it: a field, a new set in an old workout, the same day again, and a deleted workout
    let find = |table: &str, name: &str| rows[table].as_array().unwrap().iter().find(|r| r["title"] == name || r["name"] == name).unwrap()["id"].clone();
    let blocks = json!([
        [{ "tool": "list_plans" }, { "tool": "read_plan", "plan": "strength", "from": "2027-01-04", "to": "2027-01-04" }],
        [{ "tool": "change_plan", "plan": "Strength", "title": "Power", "targets": { "protein": 160 },
            "add": { "exercise_sets": [{ "workout_id": find("workouts", "Push"), "exercise": "Dips", "repetitions": 12 }], "sport_daily": [{ "date": "2027-01-04", "water": 2000 }] },
            "change": { "meals": [{ "id": find("meals", "Chicken"), "calories": 650 }] },
            "remove": { "workouts": [find("workouts", "Rest")] } }]
    ]);
    let (id, proposals) = run(&v, &agents, &work, blocks).await;
    let log = sent(&work);
    assert!(log[1].contains("Ideas") && log[1].contains("Push") && log[1].contains("Bench") && !log[1].contains("2027-01-05"));
    assert_eq!((log.len(), proposals.len()), (2, 1));
    println!("{}\n{:?}\n{}", proposals[0].summary, proposals[0].diff_before, proposals[0].diff_after);
    assert!(proposals[0].diff_before.as_ref().unwrap().contains("Chicken · calories 600"));
    let changed = approve(&v, &id).await;
    assert_eq!(changed["removed"], json!([find("workouts", "Rest")]));
    let all = v.load().await.unwrap().records;
    let plan = all["plans"].iter().find(|p| p["title"] == "Power").unwrap();
    assert_eq!(plan["settings"]["targets"], json!({ "calories": 2500, "protein": 160 }));
    assert_eq!((all["workouts"].len(), all["exercise_sets"].len(), all["meals"][0]["calories"].clone()), (1, 5, json!(650)));
    assert_eq!((all["sport_daily"].len(), all["sport_daily"][0]["water"].clone(), all["sport_daily"][0]["weight"].clone()), (1, json!(2000), json!(80.0)));
}

#[tokio::test]
async fn wrong_plan_calls_are_explained_and_stale_ones_refused() {
    let (v, agents, work) = setup("claude", SCRIPTED).await;
    let sport = |add: Value| json!({ "tool": "create_plan", "kind": "sport", "title": "S", "add": add });
    let blocks = json!([[
        sport(json!({ "workouts": [{ "date": "4 Jan", "title": "A" }] })),
        sport(json!({ "workouts": [{ "date": "2027-01-04" }] })),
        sport(json!({ "workouts": [{ "date": "2027-01-04", "title": "A", "duration": "long" }] })),
        sport(json!({ "workouts": [{ "date": "2027-01-04", "title": "A", "status": "maybe" }] })),
        sport(json!({ "workouts": [{ "date": "2027-01-04", "title": "A", "place": "gym" }] })),
        sport(json!({ "habits": [{ "title": "A" }] })),
        sport(json!({ "settings": [] })),
        { "tool": "create_plan", "kind": "roadmap", "title": "S" },
        { "tool": "change_plan", "plan": "Nothing", "title": "S" }
    ]]);
    let (_, proposals) = run(&v, &agents, &work, blocks).await;
    let answer = sent(&work).pop().unwrap();
    println!("{answer}");
    assert!(proposals.is_empty());
    for part in ["a date like", "workouts.title is missing", "a whole number", "out of range", "no field place", "has no habits", "no table settings", "create_roadmap", "no plan “Nothing”"] {
        assert!(answer.contains(part), "{part}");
    }

    let (id, _) = run(&v, &agents, &work, json!([[sport(json!({ "workouts": [{ "date": "2027-01-04", "title": "A", "exercise_sets": [{ "exercise": "Squat" }] }] }))]])).await;
    approve(&v, &id).await;
    let mut workout = v.load().await.unwrap().records["workouts"][0].clone();
    let change = json!([[{ "tool": "change_plan", "plan": "S", "change": { "workouts": [{ "id": workout["id"], "title": "B" }] } }]]);
    let (id, _) = run(&v, &agents, &work, change).await;
    // Another field may change meanwhile, the same one may not
    workout["duration"] = 30.into();
    ask(&v, "changeRecords", json!({ "save": [{ "table": "workouts", "record": workout }], "delete": [] })).await;
    approve(&v, &id).await;
    let now = v.load().await.unwrap().records["workouts"][0].clone();
    assert_eq!((now["title"].clone(), now["duration"].clone()), (json!("B"), json!(30)));
    let change = json!([[{ "tool": "change_plan", "plan": "S", "change": { "workouts": [{ "id": workout["id"], "title": "C" }] } }]]);
    let (id, _) = run(&v, &agents, &work, change).await;
    workout["title"] = "Mine".into();
    ask(&v, "changeRecords", json!({ "save": [{ "table": "workouts", "record": workout }], "delete": [] })).await;
    assert!(v.resolve_proposals(&id, None, true).await.unwrap_err().to_string().contains("has changed"));
    assert_eq!(v.load().await.unwrap().records["workouts"][0]["title"], "Mine");

    // What lies in a deleted workout is named too, so the screen drops it
    let (id, _) = run(&v, &agents, &work, json!([[{ "tool": "change_plan", "plan": "S", "remove": { "workouts": [workout["id"]] } }]])).await;
    assert_eq!(approve(&v, &id).await["removed"].as_array().unwrap().len(), 2);
}

#[tokio::test]
async fn agents_change_a_roadmap_in_place() {
    let (v, agents, work) = setup("claude", SCRIPTED).await;
    let create = json!([[{ "tool": "create_roadmap", "title": "Trip", "stages": [{ "title": "Plan", "tasks": ["Book"] }, { "title": "Go", "depends_on": ["Plan"], "stages": [{ "title": "Fly" }] }], "milestones": [{ "title": "Leave", "date": "2027-02-01", "stage": "Go" }] }]]);
    let (id, _) = run(&v, &agents, &work, create).await;
    let old = approve(&v, &id).await["roadmaps"][0].clone();
    let change = json!([[{ "tool": "change_roadmap", "roadmap": "Trip",
        "add": [{ "title": "Pack", "parent": "Plan", "depends_on": ["Plan"] }],
        "change": [{ "stage": "Plan", "status": "done", "end_date": "2027-01-10", "tasks": ["Pay"] }],
        "remove": ["Go"], "change_milestones": [{ "milestone": "Leave", "date": "2027-02-03" }] }]]);
    let (id, proposals) = run(&v, &agents, &work, change.clone()).await;
    println!("{}\n{:?}\n{}", proposals[0].summary, proposals[0].diff_before, proposals[0].diff_after);
    let new = approve(&v, &id).await["roadmaps"][0].clone();
    assert_eq!(new["id"], old["id"]);
    let titles: Vec<&str> = new["stages"].as_array().unwrap().iter().map(|s| s["title"].as_str().unwrap()).collect();
    assert_eq!(titles, ["Plan", "Pack"]);
    assert_eq!((new["stages"][0]["id"].clone(), new["stages"][0]["progress"].clone()), (old["stages"][0]["id"].clone(), json!(100)));
    assert_eq!(new["stages"][0]["taskIds"].as_array().unwrap().len(), 2);
    assert_eq!((new["milestones"][0]["targetDate"].clone(), new["milestones"][0]["stageId"].clone()), (json!("2027-02-03"), Value::Null));

    // The user edited it while the change was waiting
    let (id, _) = run(&v, &agents, &work, json!([[{ "tool": "change_roadmap", "roadmap": "Trip", "title": "Holiday" }]])).await;
    tokio::time::sleep(std::time::Duration::from_millis(5)).await;
    ask(&v, "saveRoadmap", json!({ "roadmap": new })).await;
    assert!(v.resolve_proposals(&id, None, true).await.is_err());
}
