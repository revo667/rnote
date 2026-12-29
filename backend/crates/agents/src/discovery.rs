use crate::cli::{Cli, Model, Options};
use serde::Serialize;
use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    process::Stdio,
    time::Duration,
};
use tokio::{process::Command, sync::OnceCell, time::timeout};

pub const AGENTS: [&str; 4] = ["claude", "codex", "agy", "copilot"];

const MARK: &str = "__rnote_path__";
static PATH: OnceCell<String> = OnceCell::const_new();

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentInfo {
    pub id: String,
    pub path: Option<String>,
    pub version: Option<String>,
    pub models: Vec<Model>,
    pub default_model: Option<String>,
    /// Why the CLI cannot be used although it is installed
    pub error: Option<String>,
}

/// Apps opened from Finder get a bare PATH, so the login shell is asked for the real one.
async fn shell_path() -> String {
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into());
    let run = Command::new(shell)
        .args(["-ilc", &format!("printf '{MARK}%s{MARK}' \"$PATH\"")])
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .output();
    let found = match timeout(Duration::from_secs(4), run).await {
        Ok(Ok(out)) => String::from_utf8_lossy(&out.stdout).split(MARK).nth(1).unwrap_or_default().to_string(),
        _ => String::new(),
    };
    let home = std::env::var("HOME").unwrap_or_default();
    let own = [".local/bin", ".gemini/bin", ".bun/bin", ".cargo/bin"].map(|d| format!("{home}/{d}"));
    let system = ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"].map(String::from);
    let inherited = std::env::var("PATH").unwrap_or_default();
    let mut dirs: Vec<String> = Vec::new();
    for dir in found.split(':').chain(inherited.split(':')).map(String::from).chain(own).chain(system) {
        if dir.starts_with('/') && !dirs.contains(&dir) {
            dirs.push(dir);
        }
    }
    dirs.join(":")
}

pub async fn path() -> &'static str {
    PATH.get_or_init(shell_path).await
}

/// The path the user chose, or the first match in PATH.
pub async fn find(agent: &str, chosen: &HashMap<String, String>) -> Option<PathBuf> {
    if let Some(path) = chosen.get(agent).filter(|p| !p.is_empty()) {
        return Some(PathBuf::from(path)).filter(|p| p.is_file());
    }
    path().await.split(':').map(|d| Path::new(d).join(agent)).find(|p| p.is_file())
}

pub async fn command(program: &Path) -> Command {
    let mut cmd = Command::new(program);
    // Set when rnote itself was started from an agent's shell
    for (key, _) in std::env::vars().filter(|(k, _)| k.starts_with("CLAUDE") && k != "CLAUDE_CONFIG_DIR") {
        cmd.env_remove(key);
    }
    cmd.env("PATH", path().await);
    cmd
}

async fn version(bin: &Path) -> Option<String> {
    let mut cmd = command(bin).await;
    let run = cmd.arg("--version").stdin(Stdio::null()).stderr(Stdio::null()).kill_on_drop(true).output();
    let out = timeout(Duration::from_secs(8), run).await.ok()?.ok()?;
    let text = String::from_utf8_lossy(&out.stdout).into_owned();
    text.split_whitespace().find(|w| w.starts_with(|c: char| c.is_ascii_digit()) && w.contains('.')).map(|w| w.trim_end_matches('.').to_string())
}

async fn info(agent: &str, chosen: &HashMap<String, String>, cwd: &Path) -> AgentInfo {
    let mut info = AgentInfo { id: agent.into(), path: None, version: None, models: Vec::new(), default_model: None, error: None };
    let Some(bin) = find(agent, chosen).await else { return info };
    info.path = Some(bin.to_string_lossy().into_owned());
    let options = Options { agent, bin: &bin, cwd, model: None, effort: None, resume: None };
    let (version, opened) = tokio::join!(version(&bin), timeout(Duration::from_secs(25), Cli::open(options)));
    info.version = version;
    match opened {
        Ok(Ok(cli)) => {
            info.models = cli.models.clone();
            info.default_model = cli.current.clone().or(info.models.first().map(|m| m.id.clone()));
        }
        Ok(Err(e)) => info.error = Some(e),
        Err(_) => info.error = Some("It did not answer in time.".into()),
    }
    info
}

pub async fn detect(chosen: &HashMap<String, String>, cwd: &Path) -> Vec<AgentInfo> {
    let [a, b, c, d] = AGENTS;
    let (a, b, c, d) = tokio::join!(info(a, chosen, cwd), info(b, chosen, cwd), info(c, chosen, cwd), info(d, chosen, cwd));
    vec![a, b, c, d]
}
