# Chat-owned artifacts

TNIA no longer has a global Documents sidebar section or manual document creation and import controls. Composer Attach remains available.

## Ownership

`App.tsx` opens generated HTML after a completed reply is saved. The generating message keeps the artifact card. The existing origin key identifies the stored artifact, so reopening preserves edits. Chat switching and New chat close the viewer.

The change deletes `DocumentNavigation`, startup list fetching, global summary state, manual creation and import methods, and their CSS. Hiding the list conditionally was rejected because that would retain the unwanted global workflow.

Recovery copies use document summaries stored on the owning assistant message. The store saves that reference before discarding the original recovery draft. If chat persistence fails, the original recovery draft remains available. Existing database records, including unlisted orphan artifacts, are not removed or migrated.

A failed chat-reference save can leave an extra unlisted copy in storage. The original recovery draft remains intact, and retry creates a linked copy. This change does not add cross-record transactions or delete those copies.

Automatic-open failures appear in the viewer with Retry. The original chat card also remains available.

The prompt directs UI card designs and visual mockups to HTML artifacts. Interactive calculators, charts, and actual controls retain the A2UI choice. `chatPromptVersion` advances to 8.

## Test boundaries

Editor, preview, resize, autosave, recovery, and chat-isolation tests create artifacts through the chat send fixture and reopen their message cards.

Format import, PDF reader, archive security, and Word package roundtrip checks use `app/tests/harness/index.html`. This separate test-only page imports the production readers and converters. It is built into `app/reader-test-dist` and served on port 14826. The production build has no entry for this page. The main app tests use the production output on port 14825.

Composer attachment tests still exercise real DOCX and PDF text extraction, malformed files, worker cancellation, and extraction deadlines.

## Task record

- Grounded the sidebar, artifact origin, session recovery, and workspace persistence inline.
- Compared deletion with conditional hiding. Chose deletion.
- Kept one source writer in a worktree from `fde7b9c`. No further delegation was permitted.
- Checked TypeScript before the expanded tests.
- Ran browser checks independently from Rust tests. Shared source edits stayed with one writer.
- Preserved database identity and storage rather than redesigning the document schema.
- Skipped pushes, pull requests, releases, native probes, and live provider calls because they were not authorized.

## Verification

Commands run from `app` unless noted:

- `npx tsc --noEmit` passes.
- `npx tsc --noEmit -p tests/harness/tsconfig.json` passes.
- `npm test -- --workers=4` builds the production app and isolated reader page. The expanded run passes 98 Chromium and WebKit cases.
- `cargo test` from `app/src-tauri` passes all 38 tests.
- `npm run build` passes. The existing large-chunk warning remains.
- `git diff --check` passes.

A scan of the production JavaScript confirms that manual creation labels, the global list command, and reader-fixture controls are absent.

Landing-page and UI-card fixtures prove automatic styled preview, edits reused by the owning card, chat isolation, New chat cleanup, reload reopening, absence of sidebar document controls and titles, retained orphan data, and no global document-list request.

After integration, the parent reran all 98 browser tests, 38 Rust tests, and both
TypeScript checks. The parent inspected the WebKit screenshot showing only
folders and chats in the sidebar, with the artifact card in its chat and Attach
still visible. The production JavaScript scan found none of the removed controls
or reader-fixture entry points.

The macOS release bundle built successfully at
`app/src-tauri/target/release/bundle/macos/TNIA.app`. Packaging reused the
production frontend built and tested by `npm test`, with
`npm run tauri build -- --bundles app --config '{"build":{"beforeBuildCommand":null}}'`.
The rebuilt normal app was not launched against personal data.

No personal application data was opened. Provider output is fixture-supplied, so
these tests do not measure live model generation quality.
