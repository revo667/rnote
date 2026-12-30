mod commands;
mod reminders;
mod sync;

use rnote_agents::Agents;
use rnote_core::Vault;
use std::time::Duration;
use tauri::{
    AppHandle, Emitter, Manager, RunEvent, WindowEvent,
    menu::{Menu, MenuItem, PredefinedMenuItem, Submenu},
};

fn show(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let line = || PredefinedMenuItem::separator(app);
    Menu::with_items(
        app,
        &[
            &Submenu::with_items(
                app,
                "rnote",
                true,
                &[
                    &PredefinedMenuItem::about(app, None, None)?,
                    &line()?,
                    &PredefinedMenuItem::hide(app, None)?,
                    &PredefinedMenuItem::hide_others(app, None)?,
                    &PredefinedMenuItem::show_all(app, None)?,
                    &line()?,
                    &MenuItem::with_id(app, "quit", "Quit rnote", true, Some("Cmd+Q"))?,
                ],
            )?,
            &Submenu::with_items(
                app,
                "Edit",
                true,
                &[
                    &PredefinedMenuItem::undo(app, None)?,
                    &PredefinedMenuItem::redo(app, None)?,
                    &line()?,
                    &PredefinedMenuItem::cut(app, None)?,
                    &PredefinedMenuItem::copy(app, None)?,
                    &PredefinedMenuItem::paste(app, None)?,
                    &PredefinedMenuItem::select_all(app, None)?,
                ],
            )?,
            &Submenu::with_items(
                app,
                "Window",
                true,
                &[&PredefinedMenuItem::minimize(app, None)?, &PredefinedMenuItem::fullscreen(app, None)?, &line()?, &PredefinedMenuItem::close_window(app, None)?],
            )?,
        ],
    )
}

/// The page saves what is still being typed, then calls `quit`. It gets three seconds for that.
fn ask_to_quit(app: &AppHandle) {
    let _ = app.emit("quit", ());
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(3)).await;
        app.exit(0);
    });
}

pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            let vault = tauri::async_runtime::block_on(Vault::open_with(&dir, sync::keys()))?;
            app.manage(Agents::new(dir.join("agents")));
            app.manage(vault);
            app.set_menu(menu(app.handle())?)?;
            app.on_menu_event(|app, event| {
                if event.id() == "quit" {
                    ask_to_quit(app);
                }
            });
            tauri::async_runtime::spawn(reminders::watch(app.handle().clone()));
            tauri::async_runtime::spawn(sync::watch(app.handle().clone()));
            Ok(())
        })
        .on_window_event(|window, event| {
            // Closing the window keeps reminders running
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::request,
            commands::vault_path,
            commands::import_notes,
            commands::export_note,
            commands::export_vault,
            commands::import_ics,
            commands::export_ics,
            commands::choose_folder,
            commands::open_attachment,
            commands::open_url,
            commands::detect_agents,
            commands::choose_agent,
            commands::send_prompt,
            commands::stop_prompt,
            commands::quit,
        ])
        .build(tauri::generate_context!())
        .expect("rnote could not start");
    app.run(|app, event| {
        #[cfg(target_os = "macos")]
        if let RunEvent::Reopen { .. } = event {
            show(app);
        }
        #[cfg(not(target_os = "macos"))]
        let _ = (app, event);
    });
}
