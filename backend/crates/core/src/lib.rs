//! The vault: notes, tasks, calendar, search, notifications and AI chats on SQLite.
//! Knows nothing about Tauri or the CLI agents.

pub mod calendar;
pub mod chats;
pub mod files;
pub mod ics;
pub mod import;
pub mod notes;
pub mod notifications;
pub mod request;
pub mod search;
pub mod tasks;
pub mod text;
mod vault;

pub use request::Request;
pub use vault::{Changes, Error, Folder, Result, Space, Vault, now};
