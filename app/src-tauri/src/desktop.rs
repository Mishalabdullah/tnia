#[derive(serde::Deserialize, serde::Serialize)]
pub(crate) struct Snapshot {
    dock: bool,
    notch: bool,
    chime: bool,
    active: String,
    title: String,
    provider: String,
    messages: Vec<Message>,
    #[serde(skip_serializing_if = "Option::is_none")]
    chats: Option<Vec<Chat>>,
    running: u32,
    busy: bool,
    blocked: String,
    completion: u64,
    accent: String,
    ack: String,
}

#[derive(serde::Deserialize, serde::Serialize)]
struct Chat {
    id: String,
    title: String,
    project: String,
    provider: String,
    running: bool,
}

#[derive(serde::Deserialize, serde::Serialize)]
struct Message {
    role: String,
    text: String,
}

#[tauri::command]
pub(crate) fn desktop_snapshot(snapshot: Snapshot) {
    #[cfg(target_os = "macos")]
    mac::update(snapshot);
    #[cfg(not(target_os = "macos"))]
    drop(snapshot);
}

#[cfg(target_os = "macos")]
pub(crate) use mac::{handle_event, install};

#[cfg(target_os = "macos")]
mod mac {
    use std::ffi::{CStr, CString, c_char};
    use std::sync::OnceLock;
    use tauri::{AppHandle, Emitter, Manager, RunEvent, WindowEvent};

    static APP: OnceLock<AppHandle> = OnceLock::new();

    unsafe extern "C" {
        fn wing_snapshot(json: *const c_char);
    }

    pub(crate) fn install(app: &AppHandle) {
        let _ = APP.set(app.clone());
    }

    pub(super) fn update(snapshot: super::Snapshot) {
        let Some(app) = APP.get() else { return };
        let Ok(bytes) = serde_json::to_vec(&snapshot) else {
            return;
        };
        let Ok(json) = CString::new(bytes) else {
            return;
        };
        let _ = app.run_on_main_thread(move || {
            // The native panel copies the JSON synchronously on the AppKit thread.
            unsafe { wing_snapshot(json.as_ptr()) };
        });
    }

    fn reveal(app: &AppHandle) {
        if let Some(main) = app.get_webview_window("main") {
            let _ = main.unminimize();
            let _ = main.show();
            let _ = main.set_focus();
        }
    }

    #[unsafe(no_mangle)]
    unsafe extern "C" fn wing_action(json: *const c_char) {
        let Some(app) = APP.get() else { return };
        if json.is_null() {
            return;
        }
        // AppKit lends a NUL-terminated UTF-8 string for this call only.
        let bytes = unsafe { CStr::from_ptr(json) }.to_bytes();
        let Ok(action) = serde_json::from_slice::<serde_json::Value>(bytes) else {
            return;
        };
        match action["type"].as_str() {
            Some("open") => reveal(app),
            Some("send" | "stop" | "new" | "switch") => {
                let _ = app.emit_to("main", "desktop-action", action);
            }
            _ => {}
        }
    }

    pub(crate) fn handle_event(app: &AppHandle, event: RunEvent) {
        match event {
            RunEvent::WindowEvent {
                label,
                event: WindowEvent::CloseRequested { api, .. },
                ..
            } if label == "main" => {
                if let Some(main) = app.get_webview_window("main") {
                    api.prevent_close();
                    let _ = main.hide();
                }
            }
            RunEvent::Reopen { .. } => reveal(app),
            _ => {}
        }
    }
}
