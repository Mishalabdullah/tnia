use tauri::ipc::{InvokeBody,Request,Response};
use crate::{database::{AttachmentRef,AttachmentUpload},with_document_store};
#[tauri::command]
pub(crate) async fn store_attachment(app:tauri::AppHandle,request:Request<'_>)->Result<AttachmentRef,String>{
    let InvokeBody::Raw(body)=request.body() else {return Err("Attachment upload requires a binary envelope.".into());};
    if body.len()<5 || body.len()>21*1024*1024 {return Err("Invalid attachment upload size.".into());}
    let prefix:[u8;4]=body[..4].try_into().map_err(|_|"Missing attachment manifest.")?;
    let length=u32::from_le_bytes(prefix) as usize;
    if length>256*1024 || length+4>body.len(){return Err("Invalid attachment manifest size.".into());}
    let upload:AttachmentUpload=serde_json::from_slice(&body[4..4+length]).map_err(|e|format!("Invalid attachment metadata: {e}"))?;
    let bytes=body[4+length..].to_vec();
    with_document_store(app,move|db|db.store_attachment(upload,&bytes)).await
}

#[tauri::command]
pub(crate) async fn read_image_attachment(app: tauri::AppHandle, id: String) -> Result<Response, String> {
    with_document_store(app, move |db| db.read_image_attachment(&id)).await.map(Response::new)
}
