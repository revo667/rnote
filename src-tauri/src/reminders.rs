use chrono::Utc;
use rnote_core::{Vault, notifications::Notification};
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_notification::NotificationExt;

fn banner(app: &AppHandle, title: &str, body: &str) {
    if let Err(e) = app.notification().builder().title(title).body(body).show() {
        eprintln!("notification: {e}");
    }
}

async fn tell(app: &AppHandle, vault: &Vault, found: &[Notification]) {
    let prefs = vault.setting("preferences").await.ok().flatten().unwrap_or_default();
    if prefs["macosNotifications"] == false {
        return;
    }
    // A pile of banners after a long pause helps nobody
    if found.len() > 3 {
        return banner(app, "rnote", &format!("{} reminders are waiting for you", found.len()));
    }
    for n in found {
        banner(app, &n.title, &n.detail);
    }
}

pub async fn watch(app: AppHandle) {
    let vault = app.state::<Vault>().inner().clone();
    loop {
        match vault.check_reminders(Utc::now()).await {
            Ok((found, changed)) => {
                tell(&app, &vault, &found).await;
                if changed && let Ok(changes) = vault.notifications().await {
                    let _ = app.emit("changes", changes);
                }
            }
            Err(e) => eprintln!("reminders: {e}"),
        }
        tokio::time::sleep(Duration::from_secs(20)).await;
    }
}
