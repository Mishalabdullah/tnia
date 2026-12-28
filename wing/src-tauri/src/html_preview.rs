use std::collections::HashMap;
use std::sync::Mutex;
use tauri::Manager;

#[derive(Default)]
pub(crate) struct HtmlPreviews(pub Mutex<HashMap<String, String>>);
pub(crate) const PREVIEW_CSP: &str = "sandbox; default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-src 'none'; connect-src 'none'; img-src 'none'; font-src 'none'; object-src 'none'";
fn valid_id(id: &str) -> bool { id.len()==32 && id.bytes().all(|b|b.is_ascii_digit()||(b'a'..=b'f').contains(&b)) }

#[tauri::command]
pub(crate) fn create_html_preview(app: tauri::AppHandle, id: String, html: String) -> Result<String,String> {
    if !valid_id(&id) || html.len()>1024*1024 { return Err("Invalid or oversized preview.".into()); }
    let state=app.state::<HtmlPreviews>();
    let mut previews=state.0.lock().map_err(|e|e.to_string())?;
    if previews.len()>=4 { return Err("Too many open previews. Close and reopen the document.".into()); }
    previews.insert(id.clone(),html);
    #[cfg(any(windows,target_os="android"))]
    let url=format!("http://tnia-preview.localhost/{id}");
    #[cfg(not(any(windows,target_os="android")))]
    let url=format!("tnia-preview://localhost/{id}");
    Ok(url)
}
#[tauri::command]
pub(crate) fn discard_html_preview(app:tauri::AppHandle,id:String)->Result<(),String>{
    app.state::<HtmlPreviews>().0.lock().map_err(|e|e.to_string())?.remove(&id);
    Ok(())
}
pub(crate) fn response(app:&tauri::AppHandle, request:tauri::http::Request<Vec<u8>>)->tauri::http::Response<Vec<u8>>{
    let id=request.uri().path().trim_start_matches('/');
    let html=if request.method()==tauri::http::Method::GET && valid_id(id) {
        app.state::<HtmlPreviews>().0.lock().ok().and_then(|items|items.get(id).cloned())
    } else {None};
    tauri::http::Response::builder()
        .status(if html.is_some(){200}else{404})
        .header("Content-Type","text/html; charset=utf-8")
        .header("Content-Security-Policy",PREVIEW_CSP)
        .header("Cache-Control","no-store")
        .header("X-Content-Type-Options","nosniff")
        .body(html.unwrap_or_else(||"Preview expired.".into()).into_bytes()).expect("static preview response headers")
}
