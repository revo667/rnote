//! Talks to the agent CLIs installed on this computer and turns their answers into chats and proposals.

mod assistant;
mod cli;
mod discovery;
mod tools;

pub use assistant::{Agents, Prompt, Update};
pub use cli::Model;
pub use discovery::{AGENTS, AgentInfo};
