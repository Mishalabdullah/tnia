#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum DockSide {
    Left,
    #[default]
    Right,
}

#[derive(serde::Deserialize, serde::Serialize)]
pub(crate) struct Snapshot {
    dock: bool,
    #[serde(rename = "dockSide", default)]
    dock_side: DockSide,
    notch: bool,
    chime: bool,
    active: String,
    title: String,
    provider: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pickers: Option<Pickers>,
    messages: Vec<Message>,
    #[serde(skip_serializing_if = "Option::is_none")]
    chats: Option<Vec<Chat>>,
    running: u32,
    busy: bool,
    blocked: String,
    completion: u64,
    accent: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    palette: Option<std::collections::HashMap<String, String>>,
    ack: String,
    #[serde(rename = "imageError", skip_serializing_if = "Option::is_none")]
    image_error: Option<String>,
}

#[derive(serde::Deserialize, serde::Serialize)]
struct Pickers {
    providers: Vec<Choice>,
    models: Vec<Choice>,
    model: String,
}

#[derive(serde::Deserialize, serde::Serialize)]
struct Choice {
    id: String,
    name: String,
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
pub(crate) fn set_quake_chat_shortcut(key: u32, modifiers: u32) -> Result<(), String> {
    // Carbon's command, shift, option and control flags. Never reserve plain typing.
    if key > 127 || modifiers & !0x1b00 != 0 || (modifiers != 0 && modifiers & 0x1900 == 0) {
        return Err("Choose a shortcut with Control, Option or Command.".into());
    }
    #[cfg(target_os = "macos")]
    {
        unsafe extern "C" {
            fn wing_set_shortcut(key: u32, modifiers: u32) -> i32;
        }
        if unsafe { wing_set_shortcut(key, modifiers) } == 0 {
            return Ok(());
        }
        Err("Shortcut unavailable. Another app or macOS may already use it.".into())
    }
    #[cfg(not(target_os = "macos"))]
    Err("Quake Chat requires macOS.".into())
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
            Some("send" | "stop" | "new" | "switch" | "provider" | "model") => {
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

#[cfg(test)]
mod tests {
    use super::*;

    fn snapshot_json(dock_side: Option<&str>) -> serde_json::Value {
        let mut value = serde_json::json!({
            "dock": true,
            "notch": true,
            "chime": true,
            "active": "chat-a",
            "title": "Moon phases",
            "provider": "codex",
            "messages": [],
            "running": 0,
            "busy": false,
            "blocked": "",
            "completion": 0,
            "accent": "#4285f4",
            "ack": "",
        });
        if let Some(side) = dock_side {
            value["dockSide"] = serde_json::Value::String(side.to_string());
        }
        value
    }

    #[test]
    fn dock_side_defaults_to_right_and_serializes_as_camel_case() {
        let snapshot: Snapshot = serde_json::from_value(snapshot_json(None)).unwrap();
        assert_eq!(snapshot.dock_side, DockSide::Right);

        let serialized = serde_json::to_value(snapshot).unwrap();
        assert_eq!(serialized["dockSide"], "right");
        assert!(serialized.get("dock_side").is_none());
    }

    #[test]
    fn dock_side_round_trips_left_and_right() {
        for (side, expected) in [("left", DockSide::Left), ("right", DockSide::Right)] {
            let snapshot: Snapshot = serde_json::from_value(snapshot_json(Some(side))).unwrap();
            assert_eq!(snapshot.dock_side, expected);
            let serialized = serde_json::to_value(snapshot).unwrap();
            assert_eq!(serialized["dockSide"], side);
        }
    }

    #[test]
    fn dock_side_rejects_unknown_values() {
        let invalid = snapshot_json(Some("center"));
        assert!(serde_json::from_value::<Snapshot>(invalid).is_err());
    }
}
