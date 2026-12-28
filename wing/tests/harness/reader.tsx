import { render } from "solid-js/web";
import { createSignal, For, Show } from "solid-js";
import { invoke } from "@tauri-apps/api/core";
import { DocumentPane } from "../../src/documents/DocumentPane";
import { createDocumentStore } from "../../src/documents/store";
import { decodeDocument, decodeSummary, maxHtmlBytes, type DocumentContent, type DocumentSummary } from "../../src/documents/types";
import { maxDocxBytes } from "../../src/documents/wordModel";
import { runWordWorker } from "../../src/documents/wordWorkerClient";
import { wordBodyFromSafeHtml } from "../../src/documents/wordEditorSchema";
import { importPdf } from "../../src/documents/pdfRuntime";
import { newId } from "../../src/localId";
import "../../src/App.css";

function ReaderFixture() {
  const store = createDocumentStore();
  const [items, setItems] = createSignal<DocumentSummary[]>([]);
  const [error, setError] = createSignal("");
  let loading: AbortController | undefined;
  async function refresh() {
    const documents = await invoke<unknown[]>("list_documents");
    setItems(documents.map(decodeSummary));
  }
  async function importFile(file: File, trigger: HTMLElement) {
    loading?.abort();
    const request = new AbortController();
    loading = request;
    setError("");
    try {
      const id = newId();
      const title = file.name.replace(/\.(?:html?|docx|pdf)$/i, "");
      let document;
      if (/\.pdf$/i.test(file.name)) {
        document = decodeDocument(await invoke("import_pdf_document", await importPdf(file, id, title, request.signal)));
      } else {
        let content: DocumentContent;
        if (/\.docx$/i.test(file.name)) {
          if (file.size > maxDocxBytes) throw new Error("Word files must be 8 MiB or smaller.");
          const result = await runWordWorker({ kind: "import", bytes: await file.arrayBuffer() }, request.signal);
          if (result.kind !== "imported") throw new Error("Expected imported Word content");
          content = { kind: "word", schemaVersion: 1, body: wordBodyFromSafeHtml(result.html), warnings: result.warnings };
        } else {
          if (file.size > maxHtmlBytes) throw new Error("HTML files must be 256 KiB or smaller.");
          content = { kind: "html", source: new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()) };
        }
        request.signal.throwIfAborted();
        document = decodeDocument(await invoke("create_document", { document: { id, title, content } }));
      }
      request.signal.throwIfAborted();
      store.open(document.summary, trigger);
      await refresh();
    } catch (reason) {
      if (!request.signal.aborted) setError(String(reason));
    }
  }
  void refresh();
  return <div class="app-shell has-document">
    <main class="workspace">
      <button type="button" onClick={() => void refresh()}>Reader fixture</button>
      <input type="file" aria-label="Select an HTML, Word, or PDF file" onChange={(event) => {
        const file = event.currentTarget.files?.[0];
        if (file) void importFile(file, event.currentTarget);
      }} />
      <Show when={store.pane().kind === "closed"}>
        <button type="button" onClick={() => { loading?.abort(); setError(""); store.close(); void refresh(); }}>Back to chat</button>
      </Show>
      <Show when={error()}>{(message) => <p role="alert">{message()}</p>}</Show>
      <For each={items()}>{(item) => <button type="button" onClick={(event) => store.open(item, event.currentTarget)}>{item.title}</button>}</For>
    </main>
    <DocumentPane store={store} preferredWidth={480} onWidthChange={() => {}} sidebar={false} expanded={false} toggleExpanded={() => {}} />
  </div>;
}

const root = document.getElementById("root");
if (root) render(ReaderFixture, root);
