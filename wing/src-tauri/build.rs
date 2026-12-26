fn main() {
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        println!("cargo:rerun-if-changed=src/wing_panels.m");
        cc::Build::new()
            .file("src/wing_panels.m")
            .flag("-fobjc-arc")
            .flag("-fblocks")
            .compile("wing_panels");
        // Clang emits runtime checks for AppKit availability. Rust's linker
        // omits the compiler runtime that a standalone Objective-C build adds.
        let runtime = std::process::Command::new("xcrun")
            .args(["clang", "-print-file-name=libclang_rt.osx.a"])
            .output()
            .expect("locate the macOS Clang runtime");
        assert!(runtime.status.success(), "cannot locate the macOS Clang runtime");
        let path = String::from_utf8(runtime.stdout).expect("Clang runtime path");
        println!("cargo:rustc-link-arg={}", path.trim());
        println!("cargo:rustc-link-lib=framework=Cocoa");
        println!("cargo:rustc-link-lib=framework=Carbon");
        println!("cargo:rustc-link-lib=framework=WebKit");
        println!("cargo:rustc-link-lib=framework=QuartzCore");
    }
    // All commands registered in lib.rs must have explicit application permissions.
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "load_workspace",
            "desktop_snapshot",
            "set_quake_chat_shortcut",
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
