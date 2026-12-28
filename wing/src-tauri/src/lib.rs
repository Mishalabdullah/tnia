mod catalog;
mod database;
mod discovery;
mod pdf_io;
mod html_preview;
mod attachment_io;
use attachment_io::{read_image_attachment, store_attachment};
use html_preview::{create_html_preview, discard_html_preview, HtmlPreviews};
mod providers;
mod recall;
mod memory_export;
mod word_export;
use pdf_io::{copy_pdf_document, import_pdf_document, read_pdf_original};

use memory_export::export_memories;
use word_export::export_word_document;

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use database::{
    Database, Document, DocumentSummary, Memory, MemoryAction, MemoryExpectation, MemoryKind,
    NewDocument, SaveDraftResult, StageDraft, StoredWorkspace, memory_fingerprint,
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
async fn list_memories(app: tauri::AppHandle) -> Result<Vec<Memory>, String> {
    with_document_store(app, |database| database.list_memories()).await
}

#[tauri::command]
async fn add_memory(
    app: tauri::AppHandle,
    key: String,
    text: String,
    kind: MemoryKind,
) -> Result<Vec<Memory>, String> {
    with_document_store(app, move |database| {
        database.add_memory(&key, &text, kind)
    })
    .await
}

#[tauri::command]
async fn update_memory(
    app: tauri::AppHandle,
    id: i64,
    expected: MemoryExpectation,
    key: Option<String>,
    text: Option<String>,
    kind: Option<MemoryKind>,
) -> Result<Vec<Memory>, String> {
    with_document_store(app, move |database| {
        database.update_memory(id, &expected, key.as_deref(), text.as_deref(), kind)
    })
    .await
}

#[tauri::command]
async fn delete_memory(
    app: tauri::AppHandle,
    id: i64,
    expected: MemoryExpectation,
) -> Result<Vec<Memory>, String> {
    with_document_store(app, move |database| database.delete_memory(id, &expected)).await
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
    mut request: TurnRequest,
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
        let lookup = recall::profile_key(&request.prompt, !ids.is_empty());
        let (attachments, memories, core) = tokio::select! {
            biased;
            _ = &mut cancelled => return Ok(TurnResult::stopped()),
            result = with_document_store(app.clone(), move |database| {
                let attachments = database.resolve_attachments(&ids)?;
                let (memories, mut core) = database.memories_for_turn()?;
                recall::include_requested_fact(&memories, &mut core, lookup);
                Ok((attachments, memories, core))
            }) => result?,
        };
        let fingerprint = memory_fingerprint(&memories);
        let provider = request.provider;
        let check_fingerprint = fingerprint.clone();
        let has_memories = !memories.is_empty();
        let requested_session = request.session_id.clone();
        request.session_id = with_document_store(app.clone(), move |database| {
            providers::resumable_session(
                database,
                provider,
                requested_session.as_deref(),
                &check_fingerprint,
                has_memories,
            )
        })
        .await?;
        let has_attachments = !attachments.is_empty();
        let delivery = providers::Delivery::prepare(&request, attachments, &core)?;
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
        let search_app = app.clone();
        let mut result = providers::run_with_memory_search(
            &request,
            &delivery,
            &folder,
            &opencode_config,
            &mut cancelled,
            |event| {
                let _ = events.send(event);
            },
            move |query| {
                let app = search_app.clone();
                async move {
                    with_document_store(app, move |database| {
                        database.search_memories(&query)
                    })
                    .await
                }
            },
        )
        .await?;
        if request.auto_memory
            && !has_attachments
            && request.attachment_ids.is_empty()
            && result.succeeded()
        {
            let actions = result.take_memory_actions();
            if !actions.is_empty()
                && !actions
                    .iter()
                    .any(|action| matches!(action, MemoryAction::Search { .. }))
            {
                let applied = with_document_store(app.clone(), move |database| {
                    database.apply_memory_actions(&memories, &actions)
                })
                .await;
                result.apply_auto_memory_result(applied);
            }
        }
        if let Some(session_id) = result.session_id() {
            let session_id = session_id.to_owned();
            let provider_key = request.provider.key();
            let fingerprint = fingerprint.clone();
            let recorded = with_document_store(app.clone(), move |database| {
                database.record_session(provider_key, &session_id, &fingerprint)
            })
            .await;
            if recorded.is_err() {
                result.record_session_failure();
            }
        }
        Ok(result)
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

mod desktop;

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
            #[cfg(target_os = "macos")]
            desktop::install(app.handle());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            load_workspace,
            desktop::desktop_snapshot,
            desktop::set_quake_chat_shortcut,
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
            list_memories,
            add_memory,
            update_memory,
            delete_memory,
            export_memories,
            connect_provider,
            run_turn,
            stop_turn
        ])
        .build(tauri::generate_context!())
        .expect("error while building Wing")
        .run(|_app, _event| {
            #[cfg(target_os = "macos")]
            desktop::handle_event(_app, _event);
        });
}
