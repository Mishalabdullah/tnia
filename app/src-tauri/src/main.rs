// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::process::ExitCode;

fn main() -> ExitCode {
    #[cfg(target_os = "macos")]
    if let Err(error) = check_desktop_session() {
        eprintln!("{error}");
        return ExitCode::FAILURE;
    }

    app_lib::run();
    ExitCode::SUCCESS
}

#[cfg(target_os = "macos")]
fn check_desktop_session() -> Result<(), String> {
    let output = std::process::Command::new("/bin/launchctl")
        .arg("managername")
        .output()
        .map_err(|error| format!("TNIA could not check the macOS desktop session: {error}"))?;
    let session = String::from_utf8_lossy(&output.stdout);
    let session = session.trim();
    if output.status.success() && session == "Aqua" {
        return Ok(());
    }

    let session = if session.is_empty() {
        "unknown"
    } else {
        session
    };
    Err(format!(
        "TNIA did not open: this process is in the macOS {session} session, not the desktop (Aqua) session. \
         Keystrokes could go to another app.\n\
         Run `npm run tauri dev` from Terminal.app or a Ghostty tab outside your multiplexer, \
         or open the packaged TNIA.app in Finder."
    ))
}
