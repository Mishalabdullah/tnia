use std::io::Write;
use std::path::Path;

use tauri::ipc::{InvokeBody, Request};
use tauri_plugin_dialog::DialogExt;

use crate::with_document_store;

const MAX_EXPORT_BYTES: usize = 8 * 1024 * 1024;

#[tauri::command]
pub(crate) async fn export_word_document(
    app: tauri::AppHandle,
    request: Request<'_>,
) -> Result<bool, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("A Word document must be exported as a binary package.".into());
    };
    if bytes.len() > MAX_EXPORT_BYTES || !bytes.starts_with(b"PK\x03\x04") {
        return Err("The exported Word package is invalid or exceeds 8 MiB.".into());
    }
    let header = |name| {
        request
            .headers()
            .get(name)
            .and_then(|value| value.to_str().ok())
    };
    let id = header("tnia-document-id")
        .ok_or("Missing document ID.")?
        .to_owned();
    let revision = header("tnia-document-revision")
        .and_then(|value| value.parse::<u32>().ok())
        .ok_or("Invalid document revision.")?;
    let bytes = bytes.clone();
    let title =
        with_document_store(app.clone(), move |db| db.word_export_title(&id, revision)).await?;
    tauri::async_runtime::spawn_blocking(move || {
        let name = title.replace(['/', '\\', ':'], "-");
        let Some(selected) = app
            .dialog()
            .file()
            .set_title("Export a new Word copy")
            .set_file_name(format!("{name}.docx"))
            .add_filter("Word document", &["docx"])
            .blocking_save_file()
        else {
            return Ok(false);
        };
        let path = selected.into_path().map_err(|error| error.to_string())?;
        write_word_copy(&path, &bytes)?;
        Ok(true)
    })
    .await
    .map_err(|error| error.to_string())?
}

fn write_word_copy(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if !path
        .extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| extension.eq_ignore_ascii_case("docx"))
    {
        return Err("Choose a filename ending in .docx.".into());
    }
    let parent = path.parent().ok_or("The export folder is unavailable.")?;
    let mut temporary = tempfile::NamedTempFile::new_in(parent).map_err(export_error)?;
    temporary.write_all(bytes).map_err(export_error)?;
    temporary.as_file().sync_all().map_err(export_error)?;
    temporary.persist_noclobber(path).map_err(|error| {
        if error.error.kind() == std::io::ErrorKind::AlreadyExists {
            "An existing file was left unchanged. Export again with a new filename.".to_string()
        } else {
            export_error(error.error)
        }
    })?;
    Ok(())
}

fn export_error(error: std::io::Error) -> String {
    format!("Couldn't export the Word copy: {error}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn creates_copy_without_clobbering_existing_files() {
        let directory = tempfile::tempdir().unwrap();
        let destination = directory.path().join("report.docx");
        write_word_copy(&destination, b"first package").unwrap();
        assert!(write_word_copy(&destination, b"second package").is_err());
        assert_eq!(std::fs::read(&destination).unwrap(), b"first package");
        assert!(write_word_copy(&directory.path().join("report.html"), b"data").is_err());
    }
}
