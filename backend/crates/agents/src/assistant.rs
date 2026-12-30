use crate::{
    cli::{Cli, Options},
    discovery::{self, AgentInfo},
    tools::{self, Grants, Tools},
};
use rnote_core::{
    Changes, Vault,
    chats::{NewMessage, Thread, ThreadInput},
};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::HashMap,
    path::PathBuf,
    sync::Mutex,
};
use tokio::sync::watch;

/// Rounds of reading an agent gets for one message
const ROUNDS: usize = 12;
const HISTORY: usize = 40_000;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Prompt {
    pub thread_id: String,
    pub space_id: String,
    pub text: String,
    pub mentions: Value,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Update {
    Changes { changes: Changes },
    /// The answer so far
    Text { thread_id: String, text: String },
    Trace { thread_id: String, step: String },
}

pub struct Agents {
    cwd: PathBuf,
    running: Mutex<HashMap<String, watch::Sender<bool>>>,
    known: Mutex<Vec<AgentInfo>>,
}

struct Running<'a>(&'a Agents, &'a str);

impl Drop for Running<'_> {
    fn drop(&mut self) {
        self.0.running.lock().unwrap().remove(self.1);
    }
}

async fn chosen_paths(vault: &Vault) -> HashMap<String, String> {
    let value = vault.setting("agentPaths").await.ok().flatten();
    value.and_then(|v| serde_json::from_value(v).ok()).unwrap_or_default()
}

impl Agents {
    /// The CLIs run inside `cwd`, an empty folder of the app.
    pub fn new(cwd: PathBuf) -> Self {
        Self { cwd, running: Mutex::default(), known: Mutex::default() }
    }

    pub async fn detect(&self, vault: &Vault) -> Vec<AgentInfo> {
        let found = discovery::detect(&chosen_paths(vault).await, &self.cwd).await;
        *self.known.lock().unwrap() = found.clone();
        found
    }

    pub fn stop(&self, thread_id: &str) {
        if let Some(stop) = self.running.lock().unwrap().get(thread_id) {
            stop.send_replace(true);
        }
    }

    /// Sends a message and keeps the answer in the chat. Problems become the answer, so they stay readable.
    pub async fn send(&self, vault: &Vault, prompt: Prompt, on: impl Fn(Update) + Sync) -> Result<(), String> {
        let id = prompt.thread_id.as_str();
        let (stop, stopped) = watch::channel(false);
        {
            let mut running = self.running.lock().unwrap();
            if running.contains_key(id) {
                return Err("The agent is still answering in this chat.".into());
            }
            running.insert(id.into(), stop);
        }
        let _running = Running(self, id);
        let show = |e: rnote_core::Error| e.to_string();
        let before = vault.thread(id).await.map_err(show)?;
        let agent = before.agent_id.clone();
        if before.messages.is_empty() {
            let title: String = prompt.text.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(48).collect();
            let named = ThreadInput { id: id.into(), title, agent_id: agent.clone(), model_id: before.model_id.clone(), thinking: before.thinking.clone(), pinned: before.pinned };
            vault.save_thread(named).await.map_err(show)?;
        }
        let question = NewMessage { thread_id: id, role: "user", agent_id: &agent, content: &prompt.text, mentions: prompt.mentions.clone(), trace: vec![], proposals: vec![] };
        on(Update::Changes { changes: vault.add_message(question).await.map_err(show)? });

        let mut trace = Vec::new();
        let mut said = String::new();
        let mut tools = Tools {
            vault,
            grants: Grants::new(&vault.thread(id).await.map_err(show)?),
            space_id: &prompt.space_id,
            read_only: vault.setting("preferences").await.map_err(show)?.is_some_and(|p| p["agentWriteApproval"] == "read_only"),
            proposals: Vec::new(),
        };
        let result = self.answer(vault, &before, &prompt, &mut tools, stopped.clone(), &mut said, &mut trace, &on).await;
        if *stopped.borrow() {
            trace.push("Stopped by you".into());
            if said.is_empty() {
                said = "Stopped.".into();
            }
        } else if let Err(error) = result {
            said = if said.is_empty() { error } else { format!("{said}\n\n{error}") };
        }
        if said.is_empty() {
            said = if tools.proposals.is_empty() { "The agent sent an empty answer.".into() } else { "Here is what I suggest.".into() };
        }
        let answer = NewMessage { thread_id: id, role: "assistant", agent_id: &agent, content: &said, mentions: json!([]), trace, proposals: tools.proposals };
        on(Update::Changes { changes: vault.add_message(answer).await.map_err(show)? });
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    async fn answer(
        &self,
        vault: &Vault,
        thread: &Thread,
        prompt: &Prompt,
        tools: &mut Tools<'_>,
        mut stop: watch::Receiver<bool>,
        said: &mut String,
        trace: &mut Vec<String>,
        on: &(impl Fn(Update) + Sync),
    ) -> Result<(), String> {
        let agent = thread.agent_id.as_str();
        let bin = discovery::find(agent, &chosen_paths(vault).await).await.ok_or_else(|| format!("The {agent} CLI was not found on this computer."))?;
        let model = Some(thread.model_id.as_str()).filter(|m| !m.is_empty() && *m != "default");
        let thinks = self.known.lock().unwrap().iter().filter(|a| a.id == agent).flat_map(|a| &a.models).any(|m| m.id == thread.model_id && m.supports_thinking);
        let context = tools.context(&prompt.mentions).await?;
        let options = |resume| Options { agent, bin: &bin, cwd: &self.cwd, model, effort: Some(thread.thinking.as_str()).filter(|_| thinks), resume };

        let key = tools::session_key(agent);
        let session = thread.session_id.as_deref().filter(|_| thread.session_agent.as_deref() == Some(&key));
        let fresh = || format!("{}\n{}{context}\n{}", tools::GUIDE, history(thread), prompt.text);
        let mut resumed = session.is_some();
        let mut stop_open = stop.clone();
        let mut open = async |resume| tokio::select! {
            cli = Cli::open(options(resume)) => cli,
            _ = stop_open.wait_for(|s| *s) => Err("Stopped.".to_string()),
        };
        let mut cli = match session {
            Some(id) => match open(Some(id)).await {
                Ok(cli) => cli,
                Err(_) => {
                    resumed = false;
                    open(None).await?
                }
            },
            None => open(None).await?,
        };
        let mut message = if resumed { format!("{context}\n{}", prompt.text) } else { fresh() };
        let mut step = |text: String| {
            on(Update::Trace { thread_id: thread.id.clone(), step: text.clone() });
            trace.push(text);
        };

        for _ in 0..ROUNDS {
            let earlier = said.clone();
            let join = |answer: &str| [earlier.as_str(), tools::visible(answer)].into_iter().filter(|t| !t.is_empty()).collect::<Vec<_>>().join("\n\n");
            let turn = cli.turn(&message, &mut stop, |answer| {
                *said = join(answer);
                on(Update::Text { thread_id: thread.id.clone(), text: said.clone() });
            });
            let answer = match turn.await {
                Ok(answer) => answer,
                // The CLI no longer has the session: start over with the history
                Err(_) if resumed && said.is_empty() && !*stop.borrow() => {
                    resumed = false;
                    cli = open(None).await?;
                    message = fresh();
                    continue;
                }
                Err(e) => return Err(e),
            };
            vault.set_session(&thread.id, &key, cli.session.as_deref()).await.map_err(|e| e.to_string())?;
            resumed = false;
            if *stop.borrow() {
                return Ok(());
            }
            let calls = match tools::calls(&answer) {
                Ok(calls) => calls,
                Err(e) => vec![json!({ "tool": "", "error": e })],
            };
            let mut results = Vec::new();
            for call in &calls {
                let tool = call["tool"].as_str().unwrap_or_default();
                let about = ["note", "query", "plan", "roadmap", "title", "folder"].iter().find_map(|k| call[k].as_str()).unwrap_or_default();
                let result = match call["error"].as_str() {
                    Some(e) => Err(e.to_string()),
                    None => tools.run(call).await,
                };
                let name = format!("{} {about}", tool.replace('_', " "));
                match result {
                    Ok(Some(value)) => {
                        step(name.trim().to_string());
                        results.push(json!({ "tool": tool, "result": value }));
                    }
                    Ok(None) => step(format!("Proposed: {}", name.trim())),
                    Err(e) => {
                        step(format!("{}: {e}", name.trim()));
                        results.push(json!({ "tool": tool, "about": about, "error": e }));
                    }
                }
            }
            if results.is_empty() {
                return Ok(());
            }
            message = format!("Results of your calls:\n{}\nGo on. Writing calls without an error here are already proposed, do not repeat them.", json!(results));
        }
        Err("The agent kept reading without coming to an end, so it was stopped.".into())
    }
}

/// Earlier messages, for a CLI that has not seen this chat
fn history(thread: &Thread) -> String {
    let mut kept = Vec::new();
    let mut size = 0;
    for m in thread.messages.iter().rev() {
        size += m.content.len();
        if size > HISTORY {
            break;
        }
        kept.push(format!("{}: {}", if m.role == "user" { "User" } else { "You" }, m.content));
    }
    if kept.is_empty() {
        return String::new();
    }
    kept.reverse();
    format!("The chat so far:\n<chat>\n{}\n</chat>\n", kept.join("\n\n"))
}
