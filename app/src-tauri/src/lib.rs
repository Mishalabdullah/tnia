mod catalog;
mod database;
mod discovery;
mod providers;

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use database::{Database, StoredWorkspace};
use providers::{Provider, TurnEvent, TurnRequest, TurnResult};
use tauri::{Manager, ipc::Channel};
use tokio::sync::oneshot;

#[derive(Default)]
struct RunningTurns(Mutex<HashMap<String, Option<oneshot::Sender<()>>>>);

#[tauri::command]
async fn load_workspace(app: tauri::AppHandle) -> Result<Option<StoredWorkspace>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<Mutex<Database>>()
            .lock()
            .map_err(|error| error.to_string())?
            .load()
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn save_workspace(
    app: tauri::AppHandle,
    revision: u64,
    workspace: serde_json::Value,
) -> Result<u64, String> {
    tauri::async_runtime::spawn_blocking(move || {
        app.state::<Mutex<Database>>()
            .lock()
            .map_err(|error| error.to_string())?
            .save(revision, workspace)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn connect_provider(
    app: tauri::AppHandle,
    provider: Provider,
    executable: Option<String>,
    folder: Option<PathBuf>,
) -> Result<Vec<catalog::ModelOption>, String> {
    let folder = workspace_folder(&app, folder.as_deref())?;
    let executable = provider.executable(executable.as_deref()).await?;
    catalog::connect(provider, &executable, Some(&folder)).await
}

fn workspace_folder(app: &tauri::AppHandle, folder: Option<&Path>) -> Result<PathBuf, String> {
    match folder {
        Some(path) if path.is_absolute() && path.is_dir() => Ok(path.to_owned()),
        Some(path) => Err(format!(
            "The chat's working directory is unavailable: {}",
            path.display()
        )),
        None => {
            let folder = app
                .path()
                .app_data_dir()
                .map_err(|error| error.to_string())?
                .join("workspace");
            std::fs::create_dir_all(&folder).map_err(|error| error.to_string())?;
            Ok(folder)
        }
    }
}

#[tauri::command]
async fn run_turn(
    app: tauri::AppHandle,
    request: TurnRequest,
    events: Channel<TurnEvent>,
) -> Result<TurnResult, String> {
    request.validate()?;
    let folder = workspace_folder(&app, request.folder.as_deref())?;
    let running = app.state::<RunningTurns>();
    let (stop, cancelled) = oneshot::channel();
    {
        let mut turns = running.0.lock().map_err(|error| error.to_string())?;
        if turns.contains_key(&request.id) {
            return Err("This chat already has a running turn.".into());
        }
        turns.insert(request.id.clone(), Some(stop));
    }

    let result = providers::run(&request, &folder, cancelled, |event| {
        let _ = events.send(event);
    })
    .await;

    running
        .0
        .lock()
        .map_err(|error| error.to_string())?
        .remove(&request.id);
    result
}

#[tauri::command]
fn stop_turn(running: tauri::State<'_, RunningTurns>, id: String) -> Result<(), String> {
    let mut turns = running.0.lock().map_err(|error| error.to_string())?;
    if let Some(stop) = turns.get_mut(&id).and_then(Option::take) {
        // Keep the chat slot reserved until the child has actually exited.
        let _ = stop.send(());
    }
    Ok(())
}

pub fn run() {
    tauri::Builder::default()
        .manage(RunningTurns::default())
        .setup(|app| {
            let data = app.path().app_data_dir()?;
            let database =
                Database::open(&data.join("tnia.sqlite")).map_err(std::io::Error::other)?;
            app.manage(Mutex::new(database));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            load_workspace,
            save_workspace,
            connect_provider,
            run_turn,
            stop_turn
        ])
        .run(tauri::generate_context!())
        .expect("error while running TNIA");
}
