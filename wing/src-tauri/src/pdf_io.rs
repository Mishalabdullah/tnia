use crate::{
    database::{Document, MAX_PDF_BYTES, MAX_PDF_JSON, NewDocument, PdfImport},
    with_document_store,
};
use tauri::ipc::{InvokeBody, Request, Response};

#[tauri::command]
pub(crate) async fn import_pdf_document(
    app: tauri::AppHandle,
    request: Request<'_>,
) -> Result<Document, String> {
    let InvokeBody::Raw(body) = request.body() else {
        return Err("PDF import requires a binary envelope.".into());
    };
    if body.len() < 9 || body.len() > MAX_PDF_BYTES + MAX_PDF_JSON + 4 {
        return Err("PDF import exceeds its byte limit.".into());
    }
    let prefix: [u8; 4] = body[..4]
        .try_into()
        .map_err(|_| "Missing PDF manifest length.")?;
    let length = u32::from_le_bytes(prefix) as usize;
    if length > MAX_PDF_JSON || length + 4 > body.len() || body.len() - length - 4 > MAX_PDF_BYTES {
        return Err("Invalid PDF envelope bounds.".into());
    }
    let manifest: PdfImport = serde_json::from_slice(&body[4..length + 4])
        .map_err(|e| format!("Invalid PDF manifest: {e}"))?;
    let bytes = body[length + 4..].to_vec();
    with_document_store(app, move |db| db.import_pdf_document(manifest, &bytes)).await
}
#[tauri::command]
pub(crate) async fn read_pdf_original(
    app: tauri::AppHandle,
    document_id: String,
    asset_id: String,
) -> Result<Response, String> {
    with_document_store(app, move |db| db.read_pdf_original(&document_id, &asset_id))
        .await
        .map(Response::new)
}
#[tauri::command]
pub(crate) async fn copy_pdf_document(
    app: tauri::AppHandle,
    source_id: String,
    document: NewDocument,
) -> Result<Document, String> {
    with_document_store(app, move |db| db.copy_pdf_document(&source_id, document)).await
}
