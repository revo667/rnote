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
    let shown = Mutex::new(Vec::new());
    let on = |u: Update| if let Update::Text { text, .. } = u { shown.lock().unwrap().push(text) };
    agents.send(&v, prompt("do it", json!([{ "kind": "note", "id": "n", "label": "Plan" }])), on).await.unwrap();
    let t = v.thread("c").await.unwrap();
    assert_eq!((t.title.as_str(), t.messages.len()), ("do it", 2));
    let m = &t.messages[1];
    assert_eq!(m.content, "Turn 1.\n\nTurn 2.");
    assert!(shown.lock().unwrap().iter().all(|s| !s.contains('`')));
    let log = sent(&work);
    assert!(log[0].contains("first") && log[1].contains("No note “Secret” was shared") && !log.concat().contains("hidden words"));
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
