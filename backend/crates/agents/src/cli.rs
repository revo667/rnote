//! One running agent CLI. Claude speaks stream-json, Codex its app-server protocol, the others ACP.
//! No CLI gets tools or permissions of its own: every request for one is turned down.

use crate::discovery;
use serde::Serialize;
use serde_json::{Value, json};
use std::{
    path::{Path, PathBuf},
    process::Stdio,
    sync::{Arc, Mutex},
    time::Duration,
};
use tokio::{
    io::{AsyncBufReadExt, AsyncWriteExt, BufReader, Lines},
    process::{Child, ChildStdin, ChildStdout},
    sync::watch,
    time::{Instant, sleep_until},
};

type Result<T> = std::result::Result<T, String>;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Model {
    pub id: String,
    pub name: String,
    pub summary: String,
    pub supports_thinking: bool,
}

pub struct Options<'a> {
    pub agent: &'a str,
    pub bin: &'a Path,
    pub cwd: &'a Path,
    pub model: Option<&'a str>,
    pub effort: Option<&'a str>,
    pub resume: Option<&'a str>,
}

#[derive(Clone, Copy, PartialEq)]
enum Protocol {
    Claude,
    Codex,
    Acp,
}

/// Codex tools that could reach outside the chat
const CODEX_OFF: [&str; 9] = ["shell_tool", "unified_exec", "apps", "plugins", "hooks", "browser_use", "computer_use", "image_generation", "multi_agent"];

pub struct Cli {
    protocol: Protocol,
    name: &'static str,
    child: Child,
    stdin: ChildStdin,
    lines: Lines<BufReader<ChildStdout>>,
    stderr: Arc<Mutex<String>>,
    next: u64,
    cwd: PathBuf,
    model: Option<String>,
    effort: Option<String>,
    config: Vec<Value>,
    pub models: Vec<Model>,
    pub current: Option<String>,
    pub session: Option<String>,
}

impl Drop for Cli {
    fn drop(&mut self) {
        if let Some(pid) = self.child.id() {
            // SAFETY: the child leads its own process group, so only it and its helpers are stopped
            unsafe { libc::kill(-(pid as i32), libc::SIGTERM) };
        }
    }
}

fn text(v: &Value) -> Option<String> {
    v.as_str().map(String::from)
}

fn list(v: &Value) -> &[Value] {
    v.as_array().map_or(&[], Vec::as_slice)
}

/// ACP groups options one level deep at most.
fn flat(options: &Value) -> Vec<&Value> {
    list(options).iter().flat_map(|o| if o["options"].is_array() { list(&o["options"]).iter().collect() } else { vec![o] }).collect()
}

impl Cli {
    pub async fn open(o: Options<'_>) -> Result<Self> {
        let (protocol, name) = match o.agent {
            "claude" => (Protocol::Claude, "Claude Code"),
            "codex" => (Protocol::Codex, "Codex"),
            "agy" => (Protocol::Acp, "Antigravity"),
            "copilot" => (Protocol::Acp, "Copilot"),
            other => return Err(format!("{other} is not a known agent.")),
        };
        for value in [o.model, o.effort, o.resume].into_iter().flatten() {
            if value.starts_with('-') || value.chars().any(char::is_control) {
                return Err(format!("{value} is not a valid option."));
            }
        }
        let mut cmd = discovery::command(o.bin).await;
        match o.agent {
            "claude" => {
                cmd.args(["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages"]);
                cmd.args(["--permission-prompt-tool", "stdio", "--permission-mode", "dontAsk", "--tools", "", "--strict-mcp-config", "--disable-slash-commands"]);
                cmd.args(["--setting-sources", "project"]);
                for (flag, value) in [("--model", o.model), ("--effort", o.effort), ("--resume", o.resume)] {
                    cmd.args(value.map(|v| [flag, v]).into_iter().flatten());
                }
            }
            "codex" => {
                cmd.arg("app-server");
                cmd.args(CODEX_OFF.iter().flat_map(|f| ["--disable", f]));
            }
            "agy" => {
                cmd.arg("acp");
            }
            _ => {
                cmd.arg("--acp");
                for (flag, value) in [("--model", o.model), ("--reasoning-effort", o.effort)] {
                    cmd.args(value.map(|v| [flag, v]).into_iter().flatten());
                }
            }
        }
        std::fs::create_dir_all(o.cwd).map_err(|e| e.to_string())?;
        let mut child = cmd
            .current_dir(o.cwd)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .process_group(0)
            .kill_on_drop(true)
            .spawn()
            .map_err(|e| format!("{name} could not start: {e}"))?;
        let (Some(stdin), Some(stdout), Some(errors)) = (child.stdin.take(), child.stdout.take(), child.stderr.take()) else {
            return Err(format!("{name} could not start."));
        };
        let stderr = Arc::new(Mutex::new(String::new()));
        let kept = stderr.clone();
        tokio::spawn(async move {
            let mut lines = BufReader::new(errors).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                let mut all = kept.lock().unwrap();
                all.push_str(&line);
                all.push('\n');
                let cut = all.len().saturating_sub(2000);
                let cut = (cut..all.len()).find(|i| all.is_char_boundary(*i)).unwrap_or(0);
                all.drain(..cut);
            }
        });
        let mut cli = Self {
            protocol,
            name,
            child,
            stdin,
            lines: BufReader::new(stdout).lines(),
            stderr,
            next: 0,
            cwd: o.cwd.to_path_buf(),
            model: o.model.map(String::from),
            effort: o.effort.map(String::from),
            config: Vec::new(),
            models: Vec::new(),
            current: None,
            session: None,
        };
        match protocol {
            Protocol::Claude => cli.open_claude().await?,
            Protocol::Codex => cli.open_codex(o.resume).await?,
            Protocol::Acp => cli.open_acp(o.resume).await?,
        }
        Ok(cli)
    }

    async fn send(&mut self, message: Value) -> Result<()> {
        let line = format!("{message}\n");
        if self.stdin.write_all(line.as_bytes()).await.is_err() {
            return Err(self.gone().await);
        }
        Ok(())
    }

    /// The reason a CLI closed, from what it wrote last.
    async fn gone(&mut self) -> String {
        let status = tokio::time::timeout(Duration::from_secs(2), self.child.wait()).await;
        tokio::time::sleep(Duration::from_millis(50)).await;
        let stderr = self.stderr.lock().unwrap().trim().to_string();
        match stderr.lines().rev().find(|l| !l.trim().is_empty()) {
            Some(line) => format!("{}: {}", self.name, line.trim()),
            None => match status {
                Ok(Ok(s)) => format!("{} closed ({s}).", self.name),
                _ => format!("{} stopped answering.", self.name),
            },
        }
    }

    /// The next message. Lines that are not JSON are skipped.
    async fn receive(&mut self) -> Result<Value> {
        loop {
            match self.lines.next_line().await {
                Ok(Some(line)) => {
                    if let Ok(message @ Value::Object(_)) = serde_json::from_str(&line) {
                        return Ok(message);
                    }
                }
                _ => return Err(self.gone().await),
            }
        }
    }

    fn rpc(&self, mut message: Value) -> Value {
        if self.protocol == Protocol::Acp {
            message["jsonrpc"] = "2.0".into();
        }
        message
    }

    async fn request(&mut self, method: &str, params: Value) -> Result<u64> {
        self.next += 1;
        let id = self.next;
        let message = self.rpc(json!({ "id": id, "method": method, "params": params }));
        self.send(message).await?;
        Ok(id)
    }

    /// The answer to request `id`, when `m` is one.
    fn answer(&self, m: &Value, id: u64) -> Option<Result<Value>> {
        if m["id"].as_u64() != Some(id) || m.get("method").is_some() {
            return None;
        }
        let Some(error) = m.get("error") else { return Some(Ok(m["result"].clone())) };
        let detail = text(&error["data"]).or(text(&error["data"]["message"])).or(text(&error["data"]["details"]));
        let message = text(&error["message"]).unwrap_or_else(|| "unknown error".into());
        Some(Err(match detail {
            Some(d) if !message.contains(&d) => format!("{}: {message}: {d}", self.name),
            _ => format!("{}: {message}", self.name),
        }))
    }

    /// Asks and waits, turning down whatever the CLI asks meanwhile.
    async fn call(&mut self, method: &str, params: Value) -> Result<Value> {
        let id = self.request(method, params).await?;
        loop {
            let m = self.receive().await?;
            if let Some(answer) = self.answer(&m, id) {
                return answer;
            }
            self.refuse(&m).await?;
        }
    }

    /// Says no when the message is a request for permission or anything else.
    async fn refuse(&mut self, m: &Value) -> Result<()> {
        if self.protocol == Protocol::Claude {
            if m["type"] != "control_request" {
                return Ok(());
            }
            let id = &m["request_id"];
            let response = if m["request"]["subtype"] == "can_use_tool" {
                json!({ "subtype": "success", "request_id": id, "response": { "behavior": "deny", "message": "Tools are off in rnote." } })
            } else {
                json!({ "subtype": "error", "request_id": id, "error": "not supported" })
            };
            return self.send(json!({ "type": "control_response", "response": response })).await;
        }
        let (Some(id), Some(method)) = (m.get("id"), m["method"].as_str()) else { return Ok(()) };
        let reply = match method {
            "session/request_permission" => {
                let reject = list(&m["params"]["options"]).iter().find(|o| o["kind"] == "reject_once");
                let outcome = reject.map_or(json!({ "outcome": "cancelled" }), |o| json!({ "outcome": "selected", "optionId": o["optionId"] }));
                json!({ "id": id, "result": { "outcome": outcome } })
            }
            "item/commandExecution/requestApproval" | "item/fileChange/requestApproval" => json!({ "id": id, "result": { "decision": "decline" } }),
            _ => json!({ "id": id, "error": { "code": -32601, "message": "not supported" } }),
        };
        let reply = self.rpc(reply);
        self.send(reply).await
    }

    async fn open_claude(&mut self) -> Result<()> {
        self.send(json!({ "type": "control_request", "request_id": "init", "request": { "subtype": "initialize" } })).await?;
        let info = loop {
            let m = self.receive().await?;
            if m["type"] == "control_response" && m["response"]["request_id"] == "init" {
                if m["response"]["subtype"] == "error" {
                    return Err(format!("{}: {}", self.name, m["response"]["error"].as_str().unwrap_or("it did not start")));
                }
                break m["response"]["response"].clone();
            }
            self.refuse(&m).await?;
        };
        let raw = list(&info["models"]);
        let fallback = raw.iter().find(|m| m["value"] == "default").map(|m| &m["resolvedModel"]);
        let listed: Vec<&Value> = raw.iter().filter(|m| m["value"] != "default").collect();
        self.current = listed.iter().find(|m| fallback.is_some_and(|f| !f.is_null() && m["resolvedModel"] == *f)).and_then(|m| text(&m["value"]));
        self.models = listed
            .iter()
            .filter_map(|m| {
                let id = text(&m["value"])?;
                Some(Model {
                    name: text(&m["displayName"]).unwrap_or_else(|| id.clone()),
                    summary: text(&m["description"]).unwrap_or_default(),
                    supports_thinking: m["supportsEffort"] == true,
                    id,
                })
            })
            .collect();
        Ok(())
    }

    async fn open_codex(&mut self, resume: Option<&str>) -> Result<()> {
        let client = json!({ "name": "rnote", "title": "rnote", "version": env!("CARGO_PKG_VERSION") });
        self.call("initialize", json!({ "clientInfo": client, "capabilities": null })).await?;
        self.send(json!({ "method": "initialized" })).await?;
        let found = self.call("model/list", json!({})).await?;
        let shown: Vec<&Value> = list(&found["data"]).iter().filter(|m| m["hidden"] != true).collect();
        let id = |m: &Value| text(&m["model"]).or(text(&m["id"]));
        self.current = shown.iter().find(|m| m["isDefault"] == true).and_then(|m| id(m));
        self.models = shown
            .iter()
            .filter_map(|m| {
                let id = id(m)?;
                Some(Model {
                    name: text(&m["displayName"]).unwrap_or_else(|| id.clone()),
                    summary: text(&m["description"]).unwrap_or_default(),
                    supports_thinking: list(&m["supportedReasoningEfforts"]).len() > 1,
                    id,
                })
            })
            .collect();
        let account = self.call("account/read", json!({})).await?;
        if account["requiresOpenaiAuth"] == true && account["account"].is_null() {
            return Err("Codex is not logged in. Run codex login in a terminal.".into());
        }
        if let Some(id) = resume {
            let opened = self.call("thread/resume", json!({ "threadId": id, "cwd": self.cwd, "model": self.model, "approvalPolicy": "never", "excludeTurns": true })).await?;
            self.session = text(&opened["thread"]["id"]);
        }
        Ok(())
    }

    fn option(&self, category: &str) -> Option<&Value> {
        self.config.iter().find(|o| o["category"] == category || o["id"] == category)
    }

    async fn set_option(&mut self, category: &str, value: Option<String>) -> Result<bool> {
        let Some(option) = self.option(category) else { return Ok(false) };
        let Some(value) = value.filter(|v| option["currentValue"] != v.as_str() && flat(&option["options"]).iter().any(|o| o["value"] == v.as_str())) else { return Ok(true) };
        let id = option["id"].clone();
        let result = self.call("session/set_config_option", json!({ "sessionId": self.session, "configId": id, "value": value })).await?;
        if let Some(config) = result["configOptions"].as_array() {
            self.config = config.clone();
        }
        Ok(true)
    }

    async fn open_acp(&mut self, resume: Option<&str>) -> Result<()> {
        let info = self
            .call(
                "initialize",
                json!({
                    "protocolVersion": 1,
                    "clientCapabilities": { "fs": { "readTextFile": false, "writeTextFile": false }, "terminal": false },
                    "clientInfo": { "name": "rnote", "title": "rnote", "version": env!("CARGO_PKG_VERSION") },
                }),
            )
            .await?;
        let can = &info["agentCapabilities"];
        let opened = match resume {
            Some(id) => {
                let resumes = can["sessionCapabilities"].get("resume").is_some_and(|r| !r.is_null() && *r != false);
                if !resumes && can["loadSession"] != true {
                    return Err(format!("{} cannot continue an earlier session.", self.name));
                }
                let method = if resumes { "session/resume" } else { "session/load" };
                self.session = Some(id.into());
                self.call(method, json!({ "sessionId": id, "cwd": self.cwd, "mcpServers": [] })).await?
            }
            None => {
                let opened = self.call("session/new", json!({ "cwd": self.cwd, "mcpServers": [] })).await?;
                self.session = text(&opened["sessionId"]);
                opened
            }
        };
        self.config = list(&opened["configOptions"]).to_vec();
        let thinks = self.option("thought_level").is_some_and(|o| flat(&o["options"]).len() > 1);
        let (raw, id, current) = match self.option("model") {
            Some(o) => (flat(&o["options"]), "value", &o["currentValue"]),
            None => (list(&opened["models"]["availableModels"]).iter().collect(), "modelId", &opened["models"]["currentModelId"]),
        };
        let current = text(current);
        let models = raw
            .into_iter()
            .filter_map(|m| {
                let id = text(&m[id])?;
                Some(Model { name: text(&m["name"]).unwrap_or_else(|| id.clone()), summary: text(&m["description"]).unwrap_or_default(), supports_thinking: thinks, id })
            })
            .collect();
        self.models = models;
        self.current = current;
        let model = self.model.clone();
        if !self.set_option("model", model.clone()).await?
            && let Some(model) = model.filter(|m| Some(m) != self.current.as_ref() && self.models.iter().any(|x| x.id == *m))
        {
            self.call("session/set_model", json!({ "sessionId": self.session, "modelId": model })).await?;
        }
        let effort = self.effort.clone();
        self.set_option("thought_level", effort).await?;
        Ok(())
    }

    async fn interrupt(&mut self, turn: &Option<String>) -> Result<()> {
        match self.protocol {
            Protocol::Claude => self.send(json!({ "type": "control_request", "request_id": "stop", "request": { "subtype": "interrupt" } })).await,
            Protocol::Codex => self.request("turn/interrupt", json!({ "threadId": self.session, "turnId": turn })).await.map(|_| ()),
            Protocol::Acp => {
                let message = self.rpc(json!({ "method": "session/cancel", "params": { "sessionId": self.session } }));
                self.send(message).await
            }
        }
    }

    /// Sends a message and waits for the whole answer. `on` gets the answer so far.
    /// A stopped turn returns what had arrived until then.
    pub async fn turn(&mut self, prompt: &str, stop: &mut watch::Receiver<bool>, mut on: impl FnMut(&str)) -> Result<String> {
        let mut said = String::new();
        let mut turn: Option<String> = None;
        let mut request = 0;
        match self.protocol {
            Protocol::Claude => {
                let content = json!([{ "type": "text", "text": prompt }]);
                self.send(json!({ "type": "user", "message": { "role": "user", "content": content } })).await?;
            }
            Protocol::Codex => {
                if self.session.is_none() {
                    let opened = self.call("thread/start", json!({ "cwd": self.cwd, "model": self.model, "approvalPolicy": "never" })).await?;
                    self.session = text(&opened["thread"]["id"]);
                }
                let params = json!({
                    "threadId": self.session,
                    "input": [{ "type": "text", "text": prompt, "text_elements": [] }],
                    "model": self.model,
                    "effort": self.effort,
                    "approvalPolicy": "never",
                    "sandboxPolicy": { "type": "readOnly", "networkAccess": false },
                });
                request = self.request("turn/start", params).await?;
            }
            Protocol::Acp => request = self.request("session/prompt", json!({ "sessionId": self.session, "prompt": [{ "type": "text", "text": prompt }] })).await?,
        }
        let mut streamed: Vec<String> = Vec::new();
        let mut message = String::new();
        let mut deadline: Option<Instant> = None;
        loop {
            if *stop.borrow_and_update() && deadline.is_none() && (self.protocol != Protocol::Codex || turn.is_some()) {
                self.interrupt(&turn).await?;
                deadline = Some(Instant::now() + Duration::from_secs(4));
            }
            let m = tokio::select! {
                m = self.receive() => m,
                Ok(()) = stop.changed() => continue,
                _ = sleep_until(deadline.unwrap_or_else(Instant::now)), if deadline.is_some() => return Ok(said),
            };
            let m = match m {
                Err(_) if deadline.is_some() => return Ok(said),
                other => other?,
            };
            // Text of separate messages must not run together
            let mut add = |key: &str, delta: &str| {
                if !delta.is_empty() {
                    if !streamed.iter().any(|k| k == key) {
                        streamed.push(key.into());
                        if !said.is_empty() {
                            said.push_str("\n\n");
                        }
                    }
                    said.push_str(delta);
                    on(&said);
                }
            };
            match self.protocol {
                Protocol::Claude => match m["type"].as_str().unwrap_or_default() {
                    "system" if m["subtype"] == "init" => self.session = text(&m["session_id"]).or(self.session.take()),
                    "stream_event" => {
                        let e = &m["event"];
                        if e["type"] == "message_start" {
                            message = text(&e["message"]["id"]).unwrap_or_default();
                        } else if e["delta"]["type"] == "text_delta" {
                            add(&message, e["delta"]["text"].as_str().unwrap_or_default());
                        }
                    }
                    "assistant" => {
                        let id = m["message"]["id"].as_str().unwrap_or_default().to_string();
                        // Sent whole when it was not streamed
                        if message != id {
                            for block in list(&m["message"]["content"]) {
                                add(&id, block["text"].as_str().unwrap_or_default());
                            }
                        }
                    }
                    "result" => {
                        if deadline.is_none() && (m["is_error"] == true || m["subtype"] != "success") {
                            let reason = text(&m["result"]).or(text(&m["errors"][0])).or(text(&m["subtype"])).unwrap_or_default();
                            return Err(format!("{}: {reason}", self.name));
                        }
                        return Ok(said);
                    }
                    _ => self.refuse(&m).await?,
                },
                Protocol::Codex => {
                    let p = &m["params"];
                    match m["method"].as_str().unwrap_or_default() {
                        "turn/started" => turn = text(&p["turn"]["id"]),
                        "item/agentMessage/delta" => add(p["itemId"].as_str().unwrap_or_default(), p["delta"].as_str().unwrap_or_default()),
                        "item/completed" if p["item"]["type"] == "agentMessage" => {
                            let id = p["item"]["id"].as_str().unwrap_or_default().to_string();
                            if !streamed.contains(&id) {
                                streamed.push(id);
                                if !said.is_empty() {
                                    said.push_str("\n\n");
                                }
                                said.push_str(p["item"]["text"].as_str().unwrap_or_default());
                                on(&said);
                            }
                        }
                        "turn/completed" => {
                            if p["turn"]["status"] == "failed" && deadline.is_none() {
                                return Err(format!("Codex: {}", p["turn"]["error"]["message"].as_str().unwrap_or("the turn failed")));
                            }
                            return Ok(said);
                        }
                        _ => match self.answer(&m, request) {
                            Some(Err(e)) => return Err(e),
                            Some(Ok(result)) => turn = text(&result["turn"]["id"]).or(turn),
                            None => self.refuse(&m).await?,
                        },
                    }
                }
                Protocol::Acp => {
                    if let Some(answer) = self.answer(&m, request) {
                        return match answer {
                            Err(_) if deadline.is_some() => Ok(said),
                            Err(e) => Err(e),
                            Ok(r) if r["stopReason"] == "refusal" => Err(format!("{} refused the request.", self.name)),
                            Ok(_) => Ok(said),
                        };
                    }
                    let u = &m["params"]["update"];
                    if m["method"] != "session/update" {
                        self.refuse(&m).await?;
                    } else if u["sessionUpdate"] == "agent_message_chunk" {
                        let key = u["messageId"].as_str().unwrap_or_default().to_string();
                        add(&key, u["content"]["text"].as_str().unwrap_or_default());
                    }
                }
            }
        }
    }
}
