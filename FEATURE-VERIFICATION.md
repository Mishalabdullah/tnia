# Workspace changes

The change completes resizable chat/document panes, styled isolated HTML previews, and composer attachments that reach provider inputs.

## Design

`App.tsx` owns draft selection, workspace persistence, and send sequencing. `attachments.ts` prepares selected files. SQLite owns immutable assets. `providers.rs` resolves delivery into quoted document text and private image files.

Two attachment designs were compared:

- One current attachment list requires each async completion to check the selected chat. It can attach a late result to the wrong draft.
- Draft-keyed ready references and discriminated pending/error jobs keep completion independent of selection. This is the chosen design.

Each send captures its text, provider, model, attachment IDs, and image consent before waiting. The message and references reach SQLite before the provider starts. Clearing the submitted draft preserves later edits and imports. A failed save keeps the composition and removes the unsent transcript entry.

The existing pane and preview implementations remain in place. The pane fixes account for the pointer grab offset and observe the parent after insertion. HTML previews retain root attributes as well as body attributes.

## Task record

- [x] Ground the workspace, document, SQLite, and provider flows inline.
- [x] Compare two designs and choose the draft-keyed design without a human pause.
- [x] Run the compile gate before implementation.
- [x] Keep one code owner because the frontend/backend changes share one send contract.
- [x] Keep async imports separate by draft key and job ID.
- [x] Implement and review the diff inline. No further delegation was requested.
- [x] Verify TypeScript, production frontend output, Rust tests, browser behavior, screenshots, and a native bundle.
- [x] Review scoped comments inline. Delete the stale claim that authored preview CSS is never emitted.
- [x] Skip design replacement because the chosen shape fits the implementation.
- [x] Skip a pull request, push, and release because only local commits are authorized.

## Verification

Commands run from `app` unless noted:

- `npx tsc --noEmit` passes.
- `npm test -- --workers=2` builds the frontend and passes 90 Chromium/WebKit cases.
- `cargo test --lib --locked` from `app/src-tauri` passes 38 tests.
- `npm run tauri build -- --debug --bundles app` builds `app/src-tauri/target/debug/bundle/macos/TNIA.app`.
- `git diff --check` passes.

Browser checks cover actual pane bounds at 1200 × 800 and narrow mode at 720 × 520, pointer capture, keyboard limits, preference persistence, colored CSS/grid rendering, resource bans, opaque-origin parent isolation, preview registration reuse, extraction, cancellation, draft switching, failed saves, immutable sends, truncation, image consent, unsupported transports, and empty/scanned PDFs.

The PDF timeout test stalls the worker's text extraction after loading succeeds. The real 25-second preparation deadline produces an error and terminates the worker.

Local child-process fixtures exercise initial and resumed Codex/OpenCode commands. The child reads two generated image files and records their exact bytes and stdin. The tests check private permissions, repeated image flags, Codex resume ordering, actual quoted document content, cancellation, unsuccessful exits, and file cleanup. No provider requests are made.

Review found a cancellation gap before attachment resolution. The backend now
registers Stop before waiting for SQLite and checks cancellation before executable
discovery. `cancelled_preparation_never_starts_a_provider` failed before the fix
because executable discovery ran despite cancellation. It passes after the fix.
The database-lock interleaving was reviewed in source, not reproduced in a native app.

Screenshots are generated under `app/test-results/documents-fixture-isolated-*/styled-preview.png`.

## Limits

- Browser preview tests use an HTTP route with the preview CSP. They do not prove native custom-protocol behavior. The native bundle was built but not launched.
- Codex and OpenCode image transport is covered by local command fixtures, not paid live calls. Model vision support remains unknown and requires explicit confirmation.
- Claude uses newline-terminated stream-json user messages. Its base64 image-block builder has fixture coverage, but image sends are rejected before launch because local Claude image transport is unverified.
- Antigravity rejects images before launch and accepts extracted document text.
- Attachments allow 8 files, 4 images, and 32 MiB combined per message. TXT/MD files allow 1 MiB, DOCX 8 MiB, PDF 20 MiB, and PNG/JPEG 5 MiB each.
- Extracted text stops at 40,000 Unicode characters per document and shows a warning. PDFs need readable text; there is no OCR.
- Image dimensions are limited to 4096 pixels per side and 16 million pixels.
- Removing a chip removes its draft reference and cancels its job. Stored assets are retained locally; this change does not add asset garbage collection.
- Enter sends. Shift+Enter inserts a newline.
- When the agent session resets, earlier attachment contents are not resent.
  The composer discloses this and history marks those attachments as omitted.
- The existing large-chunk frontend build warning remains.
