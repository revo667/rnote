//! Where the cloud providers keep their folders on a Mac.

use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Provider {
    pub id: String,
    pub name: String,
    /// The folder to start from, or nothing when the provider was not found
    pub path: Option<String>,
}

/// Folders of `~/Library/CloudStorage` are named after the provider and the account.
fn cloud_storage(home: &Path, prefix: &str) -> Option<PathBuf> {
    let entries = std::fs::read_dir(home.join("Library/CloudStorage")).ok()?;
    let mut found: Vec<PathBuf> = entries.flatten().filter(|e| e.file_name().to_string_lossy().starts_with(prefix)).map(|e| e.path()).collect();
    found.sort();
    found.into_iter().next()
}

pub fn find(home: &Path) -> Vec<Provider> {
    let icloud = Some(home.join("Library/Mobile Documents/com~apple~CloudDocs")).filter(|p| p.is_dir());
    // The folder with the user's own files has a translated name
    let google = cloud_storage(home, "GoogleDrive").map(|root| ["My Drive", "Drive’ım", "Drive'ım", "Meine Ablage"].map(|n| root.join(n)).into_iter().find(|p| p.is_dir()).unwrap_or(root));
    let proton = cloud_storage(home, "ProtonDrive");
    let shown = |id: &str, name: &str, path: Option<PathBuf>| Provider { id: id.into(), name: name.into(), path: path.map(|p| p.to_string_lossy().into_owned()) };
    vec![shown("icloud", "iCloud Drive", icloud), shown("google", "Google Drive", google), shown("proton", "Proton Drive", proton), shown("folder", "Custom Folder", None)]
}
