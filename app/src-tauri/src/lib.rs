mod catalog;
mod database;
mod discovery;
mod pdf_io;
mod html_preview;
mod attachment_io;
use attachment_io::{read_image_attachment, store_attachment};
use html_preview::{create_html_preview, discard_html_preview, HtmlPreviews};
mod providers;
mod word_export;
use pdf_io::{copy_pdf_document, import_pdf_document, read_pdf_original};

use word_export::export_word_document;

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use database::{
    Database, Document, DocumentSummary, NewDocument, SaveDraftResult, StageDraft, StoredWorkspace,
};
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

async fn with_document_store<T: Send + 'static>(
    app: tauri::AppHandle,
    operation: impl FnOnce(&mut Database) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let store = app.state::<Mutex<Database>>();
        let mut database = store.lock().map_err(|error| error.to_string())?;
        operation(&mut database)
    })
    .await
    .map_err(|error| error.to_string())?
}

#[tauri::command]
async fn list_documents(app: tauri::AppHandle) -> Result<Vec<DocumentSummary>, String> {
    with_document_store(app, |database| database.list_documents()).await
}

#[tauri::command]
async fn open_document(app: tauri::AppHandle, id: String) -> Result<Document, String> {
    with_document_store(app, move |database| database.open_document(&id)).await
}

#[tauri::command]
async fn create_document(app: tauri::AppHandle, document: NewDocument) -> Result<Document, String> {
    with_document_store(app, move |database| database.create_document(document)).await
}

#[tauri::command]
async fn stage_document_draft(app: tauri::AppHandle, draft: StageDraft) -> Result<(), String> {
    with_document_store(app, move |database| database.stage_document_draft(draft)).await
}

#[tauri::command]
async fn save_document(
    app: tauri::AppHandle,
    id: String,
    draft_id: String,
) -> Result<SaveDraftResult, String> {
    with_document_store(app, move |database| {
        database.commit_document_draft(&id, &draft_id)
    })
    .await
}

#[tauri::command]
async fn discard_document_draft(
    app: tauri::AppHandle,
    id: String,
    draft_id: String,
) -> Result<(), String> {
    with_document_store(app, move |database| {
        database.discard_document_draft(&id, &draft_id)
    })
    .await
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
    let opencode_config = opencode_config(&app)?;
    catalog::connect(provider, &executable, Some(&folder), &opencode_config).await
}

fn opencode_config(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?
        .join("opencode-config"))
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
    let running = app.state::<RunningTurns>();
    let (stop, mut cancelled) = oneshot::channel();
    {
        let mut turns = running.0.lock().map_err(|error| error.to_string())?;
        if turns.contains_key(&request.id) {
            return Err("This chat already has a running turn.".into());
        }
        turns.insert(request.id.clone(), Some(stop));
    }

    let result = async {
        let ids = request.attachment_ids.clone();
        let attachments = tokio::select! {
            biased;
            _ = &mut cancelled => return Ok(TurnResult::stopped()),
            result = with_document_store(app.clone(), move |database| database.resolve_attachments(&ids)) => result?,
        };
        let delivery = providers::Delivery::prepare(&request, attachments)?;
        let folder = if request.provider == Provider::Antigravity {
            // Discover the Wing agent without copying configuration into a user's project.
            let folder = workspace_folder(&app, None)?;
            providers::prepare_chat_workspace(&folder)
                .map_err(|error| format!("Couldn't prepare Antigravity's chat agent: {error}"))?;
            folder
        } else {
            workspace_folder(&app, request.folder.as_deref())?
        };
        let opencode_config = opencode_config(&app)?;
        providers::run(&request, &delivery, &folder, &opencode_config, cancelled, |event| {
            let _ = events.send(event);
        }).await
    }.await;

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
        .manage(HtmlPreviews::default())
        .register_uri_scheme_protocol("tnia-preview", |context, request| html_preview::response(context.app_handle(),request))
        .plugin(tauri_plugin_dialog::init())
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
            list_documents,
            open_document,
            create_document,
            stage_document_draft,
            save_document,
            discard_document_draft,
            export_word_document,
            import_pdf_document,
            read_pdf_original,
            copy_pdf_document,
            create_html_preview,
            discard_html_preview,
            store_attachment,
            read_image_attachment,
            connect_provider,
            run_turn,
            stop_turn
        ])
        .run(tauri::generate_context!())
        .expect("error while running Wing");
}
