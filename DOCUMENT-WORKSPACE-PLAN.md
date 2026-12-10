# Document workspace

## Current follow-up

Pane resizing, styled isolated previews, and composer attachment delivery are
implemented in the follow-up to `f911f52`. The SQLite integer-decoding compile
failure is fixed. See `FEATURE-VERIFICATION.md` for current checks and limitations.

The remaining sections record earlier design and frozen-build evidence. They do
not replace the current verification report.

## Historical work-in-progress checkpoint

This checkpoint includes unfinished attachment storage and styled-preview work.
It is not a release-ready build. Pane resizing and composer attachment delivery
remain incomplete.

At checkpoint time, `npx tsc --noEmit` and `git diff --check` pass.
`cargo test --offline --locked` fails to compile: two SQLite reads in
`app/src-tauri/src/database/attachments.rs` request `usize`, which does not
implement `FromSql`. The earlier passing checks below describe their respective
frozen units, not this partial checkpoint. Browser tests were not rerun for this
checkpoint.

The HTML preview boundary description below also describes the earlier reviewed
unit. New preview-protocol and CSS changes require fresh integration and security
review before being treated as approved.

## Scope and status

- [x] Local document storage, navigation, and an editor pane.
- [x] Editable HTML, explicit UTF-8 HTML import, and a static Code/Preview workflow.
- [x] HTML artifact offers on completed assistant replies. Opening an offer is a user action.
- [x] Rich-text editor with Word `.docx` import, export, and chat artifact offers.
- [x] Durable recovery of staged HTML/Word drafts after save failures or revision conflicts.
- [x] Bounded local PDF import, immutable original storage, reading, page navigation, zoom, text selection, and reopen.
- Deferred: PDF highlights, notes, annotation persistence, and all PDF export.

The release scope is PDF reading only. Editing PDF text, annotation controls,
annotation storage, and PDF export are out of scope. Chat providers remain text-only.

## Design decision

Both sketches select dedicated `documents` and `document_assets` tables in the
existing `tnia.sqlite`. Schema version 2 adds them in one transaction; version 3
adds `document_drafts` for durable recovery. The
workspace snapshot keeps its chat state and its own revision. Document edits
update one document row using a separate revision. Embedding documents in the
snapshot would serialize their payloads on chat changes such as typing a draft.
The asset table is in place. HTML does not write assets.

`app/src/documents/store.ts` owns document requests, save queues, and validation
of native responses. Edits are staged in SQLite before the canonical CAS write.
The canonical update and removal of its draft are one transaction. Failed or
conflicted writes leave the recovery draft intact, including across restarts.
Opening a recovered draft shows its state and does not automatically commit it.
Recovered edits continue updating the separate backup. Retry saves only against
the original base revision; a conflict cannot overwrite the external winner.
Save edits as copy creates a separate document; confirmed discard reopens the
saved version. Other sessions' backups are not deleted by a successful save.
If staging itself fails, the UI explicitly warns that the latest edits are not
backed up, keeps them in memory, and requests browser unload protection. A forced
process termination cannot recover edits that never reached SQLite.

`app/src/App.tsx` marks offers only when a turn finishes successfully.
`app/src/ChatTranscript.tsx` renders the offer in chat. The app creates or
reopens the document only when you select its card. A unique origin keeps
repeated opens on the same document, including after editing. Original replies
stay in chat history, but valid offer bodies are omitted from fallback context
for new provider sessions. Local documents and their edits never enter the
provider request automatically.

## HTML preview boundary

The Code tab keeps authored source. `app/src/documents/htmlPreview.ts` parses
source outside the browser DOM, serializes allowed HTML into a static document,
and omits scripts, navigation, forms, external resources, and arbitrary CSS.
Supported `text-align` declarations become HTML alignment hints. The empty
iframe sandbox and deny-by-default child CSP provide additional isolation.
The parent CSP is unchanged. The iframe has no message bridge.

App commands are explicitly listed in `app/src-tauri/build.rs`. Only the
local `main` webview has their permissions. Imports use a file input instead of
a path-based command. The limit is 256 KiB for HTML and 64 KiB for an offer
envelope. Imports make a local copy without writing the chosen file.

## Checks for the HTML unit

- `cd app && npx tsc --noEmit && npm run build` checks and builds the frontend.
- `cd app && npm test` covers the 20 existing cases and ten new cases across
  Chromium and WebKit. The new cases cover document creation, renaming,
  editing, reopening, save failure and retry, bounded import, offer eligibility,
  repeated opening, and the pane at 1200×800 and 720×520.
- `cd app/src-tauri && cargo test --locked` covers the 22 existing tests and two
  new tests. They cover a version 1 database, independent revisions, duplicate
  offer origin, stale writes, and malformed or oversized HTML.
- The independent browser probe drove the real preview UI on the built frontend
  with a synthetic desktop bridge. All eight fixtures passed in both Chromium
  and WebKit. The probe watched for network requests, navigation, popups,
  downloads, dialogs, script execution, and mock IPC. This is browser evidence.
- A debug macOS bundle used an isolated app identifier and a version 1 fixture.
  The real main WKWebView opened, edited, and saved an HTML document through
  native IPC. SQLite kept workspace revision 7 and migrated to schema version 2.
  The preview had empty sandbox tokens and an opaque origin. The source in
  SQLite retained the markup that the preview removed. A second, unprivileged
  WKWebView received native ACL denials for valid `load_workspace`,
  `list_documents`, and `open_document` calls over `ipc://localhost`.

## Word and recovery unit

`app/src/documents/WordEditor.tsx` provides paragraphs, headings 1–3, bold,
italic, bullet/numbered lists, and basic tables. `wordModel.ts` stores a versioned,
bounded semantic tree. Both frontend and native boundaries validate supported
nodes, marks, nesting, and metadata. Editor transactions that would exceed the
512 KiB serialized limit or introduce invalid content are rejected before display,
not silently omitted from autosave.

`wordArchive.ts` admits ZIP packages before Mammoth conversion: 8 MiB input,
256 entries, 24 MiB declared total expansion, 4 MiB per XML part, plus actual
streamed expansion checks, CRC and overlap checks. Unsafe/duplicate paths,
macros, encrypted entries, unsupported compression, and XML DTD/entity
declarations are rejected. Only checked UTF-8 XML/relationships are repackaged
for conversion. Binary images/embedded files are not inflated or passed through.
External file access and embedded style maps are disabled. `wordHtml.ts`
serializes an inert allowlist before content enters the rich-text editor.
Conversion runs in a disposable bundled worker with cancellation and a timeout.
The main CSP remains unchanged.

Imports are local editable copies, not lossless Word rendering. Import notes warn
about page layout, custom styles, images, embedded objects, links, headers,
footers, comments, and tracked changes. Pagination, fonts, exact spacing, and
advanced Word features are not preserved. Export uses `wordPackage.ts` to create
real DOCX ZIP/XML from the acknowledged saved revision. Native
`app/src-tauri/src/word_export.rs` owns the save picker: renderer arguments contain
bytes and document identity/revision, never a destination path. Export requires
`.docx` and atomically creates a new file without overwriting an existing target.
Cancellation returns without writing. No generic filesystem permission or
provider command was added.

### Verified evidence

- `app/tests/documents.spec.ts` drives actual editors and bundled conversion
  workers in Chromium and WebKit using a synthetic desktop bridge. It covers
  rich-text creation, editing, autosave/reload, Word import/export/reimport,
  exported ZIP `word/document.xml` (heading, italic, list numbering, table),
  invalid/oversized editor transaction rejection, inert Word offers, remote
  relationship/image omission, archive bounds and forged metadata rejection.
  It also covers failed staging, canonical write failure, recovered edits,
  explicit retry, conflict-copy preservation, and confirmed discard.
- `app/src-tauri/src/database/documents.rs` tests real temporary SQLite databases.
  A trigger aborts a canonical Word write; closing/reopening preserves the staged
  rich text and explicit retry commits it. Separate connections prove the CAS
  winner survives while the losing draft stays recoverable. Tests also verify
  atomic recovery replacement and retention of other sessions' backups.
- `app/src-tauri/src/word_export.rs` tests new-file export and non-clobber behavior.
- `npx tsc --noEmit`, `npm run build`, `npm test`, `cargo fmt --check`, and
  `cargo test --locked` are the repeatable project checks.
  The Word unit passes 52 browser tests across Chromium and WebKit and 28 Rust
  tests, including the pre-existing suites.
- Disposable fixtures and native probe scripts/results:
  `/private/var/folders/6q/tb29pbws2snf5gh474g0zl180000gn/T/opencode/tnia-security-DgoNii/word-unit/`.
  `roundtrip-{chromium,webkit}.docx` are real UI exports. Set
  `TNIA_WORD_FIXTURES` to that directory when running the browser suite to refresh
  them. `prepare-native.mjs` copies the built frontend and injects
  `native-probe.js`; `native-config.json` uses an isolated app identifier.
  `native-results.json` records a real macOS WKWebView import via bundled worker,
  native autosave/reopen, visible recovery without canonical overwrite, and
  explicit retry. The synthetic SQLite database is under fixture `home2/`, not
  the user's TNIA data directory. The probe invokes no provider commands.
- Command registry audit found every registered command in the application
  manifest and grants only the main webview the document permissions. This
  registry check is not a new native ACL-denial proof; the earlier HTML native
  denial evidence above remains separate.
- Exported DOCX was inspected as ZIP/XML and reopened through the importer in
  both engines. It has **not** been opened in the Microsoft Word application;
  exact Word rendering and visual fidelity remain unverified.

## PDF reader release

The user reduced the PDF unit to reading only. The implementation follows the
readiness contract's byte, page, worker, and rendering limits. Annotation types,
controls, overlays, writer dependency, export commands, and permissions from the
unfinished broader slice were removed. They are not hidden features or stubs.

`pdfModel.ts` defines PDF schema version 1 as `kind`, `schemaVersion`, `original`
and `pages`. The original reference contains a native-generated asset ID, SHA-256,
and byte length. Page metadata contains the raw CropBox, cardinal rotation, and
UserUnit. Unknown fields and versions are rejected. A future annotation schema
requires an explicit migration, not silent acceptance of extra fields.

`pdfRuntime.ts` first parses selected local files in an explicit PDF.js 6.5.438
module worker. The same-version worker is a build-emitted local URL. Passing an
explicit worker port avoids fake-worker fallback and blob/CDN workers. After
validation and worker teardown, import sends a length-prefixed binary envelope
with a bounded JSON manifest and the exact original bytes.

Two import designs were considered: an in-memory manifest-token registry followed
by binary upload, or one bounded binary envelope. The envelope avoids a shared
registry, orphan tokens, and token expiration while preserving atomic insertion.
`pdf_io.rs` checks envelope bounds before decoding. Native storage hashes bytes
and inserts the document plus immutable BLOB in one transaction. Header checking
is not full PDF validation. The worker parses page metadata before import; reopen
independently parses the original again and compares the complete page manifest.

`read_pdf_original` requires both the owning document ID and asset ID. SQL checks
BLOB length before reading. The response is binary, not JSON arrays or base64.
General document creation cannot introduce PDF references. Draft staging and
canonical saves cannot change the original reference or page manifest. Title
changes reuse the durable CAS queue. Conflict-copy uses a native transaction
that clones the owned original and rewrites the copy's asset reference. Neither
PDF bytes nor document metadata are embedded into workspace snapshots.

`PdfReader.tsx` renders one active page with selectable text, Previous/Next,
bounded page input, fit width, and 25–400% manual zoom. **Select page text** is a
keyboard-accessible selection action. Page and zoom changes cancel old tasks and
use a fresh canvas. Closing destroys the loading task and terminates its worker.
The reader has no PDF annotation, scripting, link, attachment, or form layer.
PDF-supplied actions are never wired to navigation or IPC.

Bounds:

- Original files: 50,000,000 bytes. File size is checked before `arrayBuffer`;
  native code checks received bytes before hashing or insertion.
- Pages: 1–500. Crop dimensions and UserUnit must be finite and positive.
  Effective scale-1 dimensions cannot exceed 100,000 pixels.
- PDF JSON metadata: 1 MiB. Original bytes are never part of this JSON.
- Canvas: device pixel ratio at most 2, each backing dimension at most 8192,
  and at most 16,777,216 backing pixels. The displayed render percentage reports
  the effective capped scale.
- Parsing and page rendering: 20-second timeout with worker teardown. These
  limits do not guarantee bounded intermediate memory for every hostile PDF.

The main CSP adds only `worker-src 'self'`. Font faces stay disabled. Same-version
CMaps, standard fonts, and WASM files are copied locally by
`app/scripts/pdf-resources.mjs` before development and production builds.
No provider file handoff, generic path API, remote document URL, or broader
connection/script policy was introduced.

### Reader checks and limitations

- `app/tests/documents.spec.ts` exercises all five crop/rotation/UserUnit fixtures,
  actual text selection, page/zoom changes, rename/reopen, immutable metadata,
  malformed input, 501 pages, oversized pages and original files, capped canvas
  allocation, active-content inertness, cancellation, worker teardown, and
  asset-aware conflict-copy UI. Browser IPC is synthetic.
  `npm test` now builds first and serves the production frontend through Vite
  preview. This avoids development dependency-optimization reloads during tests
  and exercises the emitted worker assets that ship in the app.
- `app/src-tauri/src/database/documents/pdf.rs` tests real temporary SQLite:
  atomic rollback when asset insertion fails; exact-byte/hash preservation through
  rename, failed save, reopen, conflict, and copy; cross-document asset denials;
  forged references/page manifests/versions; duplicate import identity; exact
  50,000,000-byte acceptance; and SQL rejection of an oversized stored BLOB.
- Fixtures are synthetic and checked in at `app/tests/fixtures/pdf/`. The original
  readiness contract and independent geometry expectations remain at
  `/private/var/folders/6q/tb29pbws2snf5gh474g0zl180000gn/T/opencode/tnia-pdf-readiness-elq5MV/`.
- Native probe scripts and frozen-build evidence are under that directory's
  `reader-unit/`. The probe uses a separate identifier and fixture-local HOME.
  It never opens the user's TNIA database or calls a provider.
  `native-results.json` records the latest production frontend running in a
  visible packaged macOS WKWebView: three real local workers, 71 worker messages,
  three terminations, text selection, page 5 at 400%, binary IPC, exact original
  bytes/hash, unchanged metadata after rename, and reopen. An unprivileged
  webview received native ACL denials for list/import/read/copy commands.
  A hidden-window probe was inconclusive because canvas rendering needs display
  frames; the passing probe uses a visible synthetic-data window.
- The integrated reader-only release passes 66 browser tests against production
  assets and 32 Rust tests. `npx tsc --noEmit`, production build,
  `cargo fmt --check`, and `git diff --check` also pass.
- Frozen review artifacts live in `reader-unit/`: `tnia-reader-source.tar.gz`,
  `tnia-reader-frontend.tar.gz`, `TNIAReaderReview.app`, and `SHA256SUMS`.
  The review app uses an isolated identifier and fixture-local HOME. It is a
  debug review build, not a signed release installer. The separate
  `NativePdfReaderProbe.app` contains test instrumentation and is not the normal
  review app.
  `TNIA-current-debug.app.tar.gz` freezes the normal bundle rebuilt from the same
  frontend. The normal bundle is also at
  `app/src-tauri/target/debug/bundle/macos/TNIA.app`, identifier `com.mishal.tnia`.
  It has no probe script or HOME override and was not launched by this agent.
  Probe HOME directories intentionally have no real provider credentials.
- This is not a full accessible PDF viewer. Text is exposed through the text
  layer, but tagged-PDF reading order, screen-reader structure, OCR for scans,
  embedded-font/CJK fidelity, and arbitrary document layout fidelity are not
  verified. Password-protected PDFs are unsupported. Existing PDF annotation
  appearances are not rendered because annotation rendering is disabled.
- Native file-picker interaction is not automated. Tests select synthetic Files
  through the actual file input; native SQLite and packaged WKWebView checks are
  separate evidence. PDF export is intentionally absent.

### Word review advisory retained

The independent frozen Word/recovery review passed with no blocking defects.
Apple `textutil` displayed unexpected italic/bold combinations in some exported
files while browser reimport preserved the intended marks. Microsoft Word was
unavailable, so this is a consumer advisory, not an established Word defect.
Evidence remains in
`/private/var/folders/6q/tb29pbws2snf5gh474g0zl180000gn/T/opencode/tnia-word-review-q4x3bM/`.
The reader-only PDF unit does not change Word mark serialization.
