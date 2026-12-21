use std::io::Write;
use std::path::Path;

use serde::Deserialize;
use tauri::ipc::{InvokeBody, Request};
use tauri_plugin_dialog::DialogExt;

use crate::database::MemoryKind;

const MAX_EXPORT_BYTES: usize = 32 * 1024 * 1024;
const EXPORT_VERSION: u32 = 1;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct MemoryExport {
    version: u32,
    memories: Vec<ExportedMemory>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ExportedMemory {
    id: i64,
    key: String,
    text: String,
    kind: MemoryKind,
}

#[tauri::command]
pub(crate) async fn export_memories(
    app: tauri::AppHandle,
    request: Request<'_>,
) -> Result<bool, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Memories must be exported as a JSON package.".into());
    };
    if bytes.len() > MAX_EXPORT_BYTES {
        return Err("The memory export is invalid or exceeds 32 MiB.".into());
    }
    validate_memory_export(bytes)?;
    let bytes = bytes.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let Some(selected) = app
            .dialog()
            .file()
            .set_title("Export memories")
            .set_file_name("wing-memories.json")
            .add_filter("JSON file", &["json"])
            .blocking_save_file()
        else {
            return Ok(false);
        };
        let path = selected.into_path().map_err(|error| error.to_string())?;
        write_memory_export(&path, &bytes)?;
        Ok(true)
    })
    .await
    .map_err(|error| error.to_string())?
}

fn validate_memory_export(bytes: &[u8]) -> Result<(), String> {
    let export: MemoryExport = serde_json::from_slice(bytes)
        .map_err(|_| "The memory export is invalid.".to_string())?;
    if export.version != EXPORT_VERSION {
        return Err("The memory export version is not supported.".into());
    }
    if export.memories.iter().any(|memory| {
        let valid_kind = match memory.kind {
            MemoryKind::Core | MemoryKind::Memory => true,
        };
        memory.id <= 0
            || !valid_kind
            || memory.key.trim().is_empty()
            || memory.text.trim().is_empty()
    }) {
        return Err("The memory export contains an invalid memory.".into());
    }
    Ok(())
}

fn write_memory_export(path: &Path, bytes: &[u8]) -> Result<(), String> {
    if !path
        .extension()
        .and_then(|extension| extension.to_str())
        .is_some_and(|extension| extension.eq_ignore_ascii_case("json"))
    {
        return Err("Choose a filename ending in .json.".into());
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
    format!("Couldn't export memories: {error}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_versioned_memory_only_exports() {
        let valid = br#"{
  "version": 1,
  "memories": [
    { "id": 1, "key": "name", "text": "Alex", "kind": "core" },
    { "id": 2, "key": "units", "text": "metric", "kind": "memory" }
  ]
}"#;
        validate_memory_export(valid).unwrap();
        validate_memory_export(br#"{"version":1,"memories":[]}"#).unwrap();

        for invalid in [
            br#"{"memories":[]}"#.as_slice(),
            br#"{"version":2,"memories":[]}"#,
            br#"{"version":1}"#,
            br#"{"version":1,"memories":[{"id":1,"key":"name","text":"Alex","kind":"core","updatedAt":1}]}"#,
            br#"{"version":1,"memories":[{"id":1,"key":"name","text":"Alex","kind":"other"}]}"#,
            br#"{"version":1,"memories":[{"id":0,"key":"name","text":"Alex","kind":"core"}]}"#,
            br#"{"version":1,"memories":[{"id":1,"key":"name","text":" ","kind":"core"}]}"#,
            b"not json",
        ] {
            assert!(validate_memory_export(invalid).is_err());
        }
    }

    #[test]
    fn creates_copy_without_clobbering_existing_files() {
        let directory = tempfile::tempdir().unwrap();
        let destination = directory.path().join("memories.json");
        let first = b"{\"version\":1,\"memories\":[]}\n";
        write_memory_export(&destination, first).unwrap();
        assert!(write_memory_export(&destination, b"second export").is_err());
        assert_eq!(std::fs::read(&destination).unwrap(), first);
        assert!(write_memory_export(&directory.path().join("memories.txt"), b"data").is_err());
    }
}
