fn main() {
    // All commands registered in lib.rs must have explicit application permissions.
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "load_workspace",
            "save_workspace",
            "list_memories",
            "add_memory",
            "update_memory",
            "delete_memory",
            "export_memories",
            "list_documents",
            "open_document",
            "create_document",
            "stage_document_draft",
            "save_document",
            "discard_document_draft",
            "export_word_document",
            "import_pdf_document",
            "read_pdf_original",
            "copy_pdf_document",
            "create_html_preview",
            "discard_html_preview",
            "store_attachment",
            "read_image_attachment",
            "connect_provider",
            "run_turn",
            "stop_turn",
        ]),
    ))
    .expect("could not build the Wing command permissions")
}
