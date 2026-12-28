import { invoke } from "@tauri-apps/api/core";
import { Editor, Extension } from "@tiptap/core";
import { createSignal, For, onCleanup, onMount, Show } from "solid-js";
import type { DocumentSession } from "./store";
import { sanitizeWordHtml } from "./wordHtml";
import { wordExtensions } from "./wordEditorSchema";
import { decodeWordBody, maxDocxBytes, maxWordBytes } from "./wordModel";
import { runWordWorker } from "./wordWorkerClient";
import { contentProblem } from "./types";
import "./wordEditor.css";

const formats = [
  { name: "Paragraph", label: "Body", active: (ed: Editor) => ed.isActive("paragraph"),
    apply: (ed: Editor) => ed.chain().focus().setParagraph().run() },
  { name: "Heading 1", label: "H1", active: (ed: Editor) => ed.isActive("heading", { level: 1 }),
    apply: (ed: Editor) => ed.chain().focus().toggleHeading({ level: 1 }).run() },
  { name: "Heading 2", label: "H2", active: (ed: Editor) => ed.isActive("heading", { level: 2 }),
    apply: (ed: Editor) => ed.chain().focus().toggleHeading({ level: 2 }).run() },
  { name: "Heading 3", label: "H3", active: (ed: Editor) => ed.isActive("heading", { level: 3 }),
    apply: (ed: Editor) => ed.chain().focus().toggleHeading({ level: 3 }).run() },
  { name: "Bold", label: "B", active: (ed: Editor) => ed.isActive("bold"),
    apply: (ed: Editor) => ed.chain().focus().toggleBold().run() },
  { name: "Italic", label: "I", active: (ed: Editor) => ed.isActive("italic"),
    apply: (ed: Editor) => ed.chain().focus().toggleItalic().run() },
  { name: "Bulleted list", label: "Bullets", active: (ed: Editor) => ed.isActive("bulletList"),
    apply: (ed: Editor) => ed.chain().focus().toggleBulletList().run() },
  { name: "Numbered list", label: "Numbers", active: (ed: Editor) => ed.isActive("orderedList"),
    apply: (ed: Editor) => ed.chain().focus().toggleOrderedList().run() },
];

export default function WordEditor(props: { session: DocumentSession }) {
  let host!: HTMLDivElement;
  let editor: Editor | undefined;
  let exportJob: AbortController | undefined;
  const [changed, setChanged] = createSignal(0);
  const [message, setMessage] = createSignal<{ kind: "error" | "status"; text: string }>();
  const [exporting, setExporting] = createSignal(false);
  const word = () => {
    const content = props.session.draft().content;
    if (content.kind !== "word") throw new Error("The Word editor received a different document type.");
    return content;
  };
  const inTable = () => { changed(); return editor?.isActive("table"); };
  const errorText = (error: unknown) => error instanceof Error ? error.message : String(error);

  onMount(() => {
    try {
      editor = new Editor({
        element: host,
        extensions: [...wordExtensions, Extension.create({
          name: "boundedWordDocument",
          dispatchTransaction({ transaction, next }) {
            if (transaction.docChanged) {
              try {
                const body = decodeWordBody(transaction.doc.toJSON());
                const problem = contentProblem({ ...word(), body });
                if (problem) throw new Error(problem);
              } catch (error) {
                setMessage({ kind: "error", text: `${errorText(error)} The change was not applied.` });
                return;
              }
            }
            next(transaction);
          },
        })],
        content: word().body,
        injectCSS: false,
        enableContentCheck: true,
        editorProps: {
          attributes: { role: "textbox", "aria-label": "Word document body", "aria-multiline": "true" },
          handlePaste(_view, event) {
            const plain = event.clipboardData?.getData("text/plain") ?? "";
            if (plain.length <= maxWordBytes && new TextEncoder().encode(plain).byteLength <= maxWordBytes) return false;
            event.preventDefault();
            setMessage({ kind: "error", text: "The pasted text exceeds the 512 KiB editor limit." });
            return true;
          },
          transformPastedHTML(html) {
            try {
              return sanitizeWordHtml(html).html;
            } catch (error) {
              setMessage({ kind: "error", text: errorText(error) });
              return "";
            }
          },
          handleDrop(_view, event) {
            event.preventDefault();
            return true;
          },
        },
        onTransaction() {
          setChanged((value) => value + 1);
        },
        onUpdate({ editor: updated }) {
          try {
            props.session.update({ content: { ...word(), body: decodeWordBody(updated.getJSON()) } });
          } catch (error) {
            setMessage({ kind: "error", text: errorText(error) });
          }
        },
      });
      setChanged((value) => value + 1);
    } catch (error) {
      setMessage({ kind: "error", text: errorText(error) });
    }
  });
  onCleanup(() => {
    editor?.destroy();
    exportJob?.abort();
  });

  async function exportCopy() {
    if (exportJob || !editor) return;
    const job = new AbortController();
    exportJob = job;
    setExporting(true);
    setMessage(undefined);
    try {
      const { draft, revision } = await props.session.savedVersion();
      if (draft.content.kind !== "word") throw new Error("Only Word documents can be exported as .docx.");
      const result = await runWordWorker({ kind: "export", body: draft.content.body, title: draft.title }, job.signal);
      if (result.kind !== "exported" || result.bytes.byteLength > maxDocxBytes) {
        throw new Error("The exported Word package exceeds the 8 MiB limit or is invalid.");
      }
      job.signal.throwIfAborted();
      const saved = await invoke<unknown>("export_word_document", result.bytes, {
        headers: { "tnia-document-id": props.session.id, "tnia-document-revision": String(revision) },
      });
      if (saved !== true && saved !== false) throw new Error("The native save dialog returned an unexpected result.");
      if (!job.signal.aborted && saved) setMessage({ kind: "status", text: "Word copy exported." });
    } catch (error) {
      if (!job.signal.aborted) setMessage({ kind: "error", text: errorText(error) });
    } finally {
      if (!job.signal.aborted) setExporting(false);
      exportJob = undefined;
    }
  }

  return (
    <>
      <div class="word-tools">
        <div class="word-formatting" role="group" aria-label="Word formatting">
          <For each={formats}>{(format) =>
            <button type="button" aria-label={format.name} title={format.name}
              aria-pressed={(changed(), Boolean(editor && format.active(editor)))}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => { if (editor) format.apply(editor); }}>{format.label}</button>
          }</For>
          <button type="button" aria-label="Insert table" disabled={inTable()}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => editor?.chain().focus().insertTable({ rows: 2, cols: 2, withHeaderRow: true }).run()}>Table</button>
          <Show when={inTable()}>
            <button type="button" onMouseDown={(event) => event.preventDefault()}
              onClick={() => editor?.chain().focus().addRowAfter().run()}>Add row</button>
            <button type="button" onMouseDown={(event) => event.preventDefault()}
              onClick={() => editor?.chain().focus().addColumnAfter().run()}>Add column</button>
            <button type="button" onMouseDown={(event) => event.preventDefault()}
              onClick={() => editor?.chain().focus().deleteTable().run()}>Delete table</button>
          </Show>
        </div>
        <button type="button" class="secondary-button word-export" disabled={exporting()}
          title="Save a new .docx file without replacing an existing file"
          onClick={() => void exportCopy()}>{exporting() ? "Exporting…" : "Export Word copy…"}</button>
      </div>
      <Show when={message()}>{(item) =>
        <p class="word-message" classList={{ "word-error": item().kind === "error" }}
          role={item().kind === "error" ? "alert" : "status"}>{item().text}</p>}
      </Show>
      <Show when={word().warnings.length}>
        <details class="word-warnings">
          <summary>Import notes</summary>
          <ul><For each={word().warnings}>{(warning) => <li>{warning}</li>}</For></ul>
        </details>
      </Show>
      <div class="word-scroll"><div ref={host} class="word-editor" /></div>
    </>
  );
}
