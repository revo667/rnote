use rnote_core::{Vault, sync::KeyStore};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

/// Keeps the keys of encrypted backup folders in the login Keychain. The passwords themselves are kept nowhere.
#[cfg(target_os = "macos")]
pub struct Keychain;

#[cfg(target_os = "macos")]
const SERVICE: &str = "com.revo667.rnote.sync";

#[cfg(target_os = "macos")]
impl KeyStore for Keychain {
    fn get(&self, target: &str) -> Option<[u8; 32]> {
        security_framework::passwords::get_generic_password(SERVICE, target).ok()?.try_into().ok()
    }
    fn set(&self, target: &str, key: &[u8; 32]) -> Result<(), String> {
        security_framework::passwords::set_generic_password(SERVICE, target, key).map_err(|e| e.to_string())
    }
    fn remove(&self, target: &str) {
        // There is none for a folder without encryption
        let _ = security_framework::passwords::delete_generic_password(SERVICE, target);
    }
}

pub fn keys() -> Box<dyn KeyStore> {
    #[cfg(target_os = "macos")]
    return Box::new(Keychain);
    #[cfg(not(target_os = "macos"))]
    Box::new(rnote_core::sync::NoKeys)
}

pub async fn watch(app: AppHandle) {
    let vault = app.state::<Vault>().inner().clone();
    loop {
        tokio::time::sleep(Duration::from_secs(3)).await;
        match vault.run_due(chrono::Utc::now().timestamp_millis()).await {
            Ok((ran, changes)) => {
                if let Some(changes) = changes {
                    let _ = app.emit("changes", changes);
                }
                if ran {
                    let _ = app.emit("sync", ());
                }
            }
            Err(e) => eprintln!("sync: {e}"),
        }
    }
}
