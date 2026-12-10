import { invoke } from "@tauri-apps/api/core";
import { createSignal } from "solid-js";
import type { Accessor } from "solid-js";
import { newId } from "../localId";
import {
  contentProblem, decodeDocument, decodeSummary, isDocumentRevision, maxHtmlBytes, validTitle,
} from "./types";
import type { ArtifactOrigin, DocumentContent, DocumentSummary, LocalDocument } from "./types";
import type { ArtifactOffer } from "./artifactOffer";
import { emptyWord, maxDocxBytes } from "./wordModel";
import { sanitizeWordHtml } from "./wordHtml";
import { runWordWorker } from "./wordWorkerClient";

type SaveStatus = { kind: "saved" } | { kind: "saving" }
  | { kind: "failed"; message: string; backedUp: boolean }
  | { kind: "recovered" | "conflict"; message: string };
type Draft = { title: string; content: DocumentContent };

export type DocumentSession = {
  id: string;
  kind: DocumentContent["kind"];
  draft: Accessor<Draft>;
  status: Accessor<SaveStatus>;
  update: (changes: Partial<Draft>) => void;
  retry: () => void;
  savedVersion: () => Promise<{ draft: Draft; revision: number }>;
  unprotected: () => boolean;
  discardBackup: () => Promise<void>;
};

type Pane = { kind: "closed" } | { kind: "opening"; title: string }
  | { kind: "error"; title: string; message: string; retry: () => void }
  | { kind: "open"; session: DocumentSession; autoPreview: boolean };

const untitled = { html: "Untitled HTML", word: "Untitled Word document", pdf: "Untitled PDF" };
const starter = "<h1>Untitled HTML</h1>\n<p>Start writing here.</p>\n";
const errorMessage = (error: unknown) => error instanceof Error ? error.message : String(error);

function createSession(document: LocalDocument, onSaved: (summary: DocumentSummary) => void): DocumentSession {
  const { id, kind } = document.summary;
  const draftId = newId();
  const recovered = document.recovery;
  let backupId = recovered?.id;
  let revision = document.summary.revision;
  let baseRevision = recovered?.baseRevision ?? revision;
  let saved = { title: document.summary.title, content: document.content };
  let staged = recovered ? { title: recovered.title, content: recovered.content } : undefined;
  let autorun = !recovered;
  let conflict = baseRevision !== revision;
  let writing: Promise<boolean> | undefined;
  const [draft, setDraft] = createSignal(staged ?? saved);
  const [status, setStatus] = createSignal<SaveStatus>(recovered ? recoveryStatus() : { kind: "saved" });

  function recoveryStatus(): SaveStatus {
    return conflict
      ? { kind: "conflict", message: "A newer saved version exists. Your edits are backed up separately." }
      : { kind: "recovered", message: "Unsaved edits were recovered from this Mac. Retry to save them." };
  }

  async function backup(snapshot: Draft) {
    if (snapshot === staged && backupId === draftId) return;
    const problem = contentProblem(snapshot.content);
    if (problem) throw new Error(problem);
    await invoke("stage_document_draft", {
      draft: { id, draftId, baseRevision, ...snapshot, replaces: backupId === draftId ? undefined : backupId },
    });
    backupId = draftId;
    staged = snapshot;
  }

  async function write() {
    let snapshot = draft();
    try {
      while ((snapshot = draft()) !== saved) {
        if (snapshot !== staged || (autorun && !conflict)) await backup(snapshot);
        if (!autorun || conflict) {
          if (draft() !== snapshot) continue;
          setStatus(recoveryStatus());
          return false;
        }
        const result = await invoke<unknown>("save_document", { id, draftId });
        if (!result || typeof result !== "object" || !("kind" in result) || !("revision" in result)
          || !isDocumentRevision(result.revision)) {
          throw new Error("The local store returned an invalid document revision.");
        }
        if (result.kind === "conflict") {
          conflict = true;
          continue;
        }
        if (result.kind !== "saved" || result.revision !== revision + 1) {
          throw new Error("The local store returned an invalid document revision.");
        }
        revision = result.revision;
        baseRevision = revision;
        saved = snapshot;
        staged = undefined;
        backupId = undefined;
        onSaved({ id, kind, title: saved.title, revision });
      }
      setStatus({ kind: "saved" });
      return true;
    } catch (reason) {
      // Another edit may have arrived while the canonical write was in flight.
      let message = errorMessage(reason);
      if (snapshot !== draft() && draft() !== staged) {
        try {
          await backup(draft());
        } catch (backupError) {
          message = errorMessage(backupError);
        }
      }
      setStatus({ kind: "failed", message, backedUp: draft() === staged });
      return false;
    } finally {
      writing = undefined;
    }
  }

  function flush() {
    if (writing) return writing;
    if (draft() === saved) return Promise.resolve(true);
    setStatus({ kind: "saving" });
    writing = Promise.resolve().then(write);
    return writing;
  }

  return {
    id, kind, draft, status,
    update(changes) {
      const current = draft();
      const next = { ...current, ...changes };
      if (next.title === current.title && next.content === current.content) return;
      setDraft(next);
      void flush();
    },
    retry() {
      autorun = true;
      void flush();
    },
    async savedVersion() {
      if (!await flush()) throw new Error("Save the latest edits before exporting a copy.");
      return { draft: saved, revision };
    },
    unprotected: () => draft() !== saved && draft() !== staged,
    async discardBackup() {
      if (writing) await writing;
      if (backupId) await invoke("discard_document_draft", { id, draftId: backupId });
    },
  };
}

export function createDocumentStore() {
  const [summaries, setSummaries] = createSignal<DocumentSummary[]>([]);
  const [listError, setListError] = createSignal<string>();
  const [pane, setPane] = createSignal<Pane>({ kind: "closed" });
  const sessions = new Map<string, DocumentSession>();
  let opening: AbortController | undefined;
  let returnFocus: HTMLElement | undefined;

  function remember(summary: DocumentSummary) {
    setSummaries((items) => items.some(({ id }) => id === summary.id)
      ? items.map((item) => item.id === summary.id && item.revision <= summary.revision ? summary : item)
      : [summary, ...items]);
  }

  async function loadList() {
    setListError(undefined);
    try {
      const result = await invoke<unknown>("list_documents");
      if (!Array.isArray(result)) throw new Error("The local document list has an unrecognized format.");
      const listed = result.map(decodeSummary);
      setSummaries((items) => {
        const newer = new Map(items.map((item) => [item.id, item]));
        const merged = listed.map((item) => {
          const known = newer.get(item.id);
          newer.delete(item.id);
          return known && known.revision > item.revision ? known : item;
        });
        return [...newer.values(), ...merged];
      });
    } catch (reason) {
      setListError(errorMessage(reason));
    }
  }

  function discardSavedSessions() {
    const current = pane();
    for (const [id, session] of sessions) {
      if (current.kind === "open" && current.session === session) continue;
      if (session.status().kind === "saved") sessions.delete(id);
    }
  }

  function activate(session: DocumentSession, autoPreview = false) {
    setPane({ kind: "open", session, autoPreview });
    discardSavedSessions();
  }

  async function show(title: string, load: (signal: AbortSignal) => Promise<LocalDocument>) {
    opening?.abort();
    const request = new AbortController();
    opening = request;
    setPane({ kind: "opening", title });
    try {
      const document = await load(request.signal);
      remember(document.summary);
      if (request.signal.aborted) return;
      const existing = sessions.get(document.summary.id);
      if (existing) {
        activate(existing);
      } else {
        const session = createSession(document, remember);
        sessions.set(session.id, session);
        activate(session);
      }
    } catch (reason) {
      if (!request.signal.aborted) {
        setPane({ kind: "error", title, message: errorMessage(reason), retry: () => void show(title, load) });
      }
    } finally {
      if (opening === request) opening = undefined;
    }
  }

  async function create(id: string, draft: Draft, origin?: ArtifactOrigin) {
    return decodeDocument(await invoke<unknown>("create_document", {
      document: {
        id, ...draft, ...(origin && { origin }),
      },
    }));
  }

  return {
    summaries, listError, loadList, pane,
    hasUnprotectedDraft: () => Array.from(sessions.values()).some((session) => session.unprotected()),
    async autoOpenWebsite(offer: ArtifactOffer, origin: ArtifactOrigin, stillSelected: () => boolean) {
      const expected = pane();
      if (offer.kind !== "html" || !stillSelected() || expected.kind === "opening" || expected.kind === "error"
        || (expected.kind === "open" && expected.session.status().kind !== "saved")) return;
      const previousDraft = expected.kind === "open" ? expected.session.draft() : undefined;
      try {
        const document = await create(newId(), { title: offer.title, content: { kind: "html", source: offer.source } }, origin);
        remember(document.summary);
        if (!stillSelected() || pane() !== expected || (expected.kind === "open"
          && (expected.session.status().kind !== "saved" || expected.session.draft() !== previousDraft))) return;
        const session = sessions.get(document.summary.id) ?? createSession(document, remember);
        sessions.set(session.id, session);
        returnFocus = undefined;
        activate(session, true);
      } catch (reason) {
        if (stillSelected() && pane() === expected) setListError(`Couldn't open the page automatically: ${errorMessage(reason)} Open its artifact card to retry.`);
      }
    },
    close(restoreFocus = true) {
      opening?.abort();
      setPane({ kind: "closed" });
      discardSavedSessions();
      const target = returnFocus;
      returnFocus = undefined;
      if (restoreFocus) queueMicrotask(() => { if (target?.isConnected) target.focus(); });
    },
    open(summary: DocumentSummary, trigger: HTMLElement) {
      returnFocus = trigger;
      const existing = sessions.get(summary.id);
      if (existing) {
        opening?.abort();
        activate(existing);
      } else {
        void show(summary.title, async () => decodeDocument(await invoke<unknown>("open_document", { id: summary.id })));
      }
    },
    discard(session: DocumentSession) {
      void show(session.draft().title, async () => {
        await session.discardBackup();
        const result = decodeDocument(await invoke<unknown>("open_document", { id: session.id }));
        sessions.delete(session.id);
        return result;
      });
    },
    saveDraftCopy(session: DocumentSession) {
      const id = newId();
      const draft = session.draft();
      const title = `${Array.from(draft.title).slice(0, 113).join("")} (copy)`;
      void show(title, async () => {
        const copy = draft.content.kind === "pdf"
          ? decodeDocument(await invoke<unknown>("copy_pdf_document", {
            sourceId: session.id, document: { id, ...draft, title },
          }))
          : await create(id, { ...draft, title });
        remember(copy.summary);
        await session.discardBackup();
        sessions.delete(session.id);
        return copy;
      });
    },
    newDocument(kind: "html" | "word", trigger: HTMLElement) {
      returnFocus = trigger;
      const id = newId();
      const content: DocumentContent = kind === "html" ? { kind, source: starter } : emptyWord();
      void show(untitled[kind], () => create(id, { title: untitled[kind], content }));
    },
    importFile(file: File, trigger: HTMLElement) {
      returnFocus = trigger;
      const id = newId();
      void show(file.name, async (signal) => {
        const name = file.name.replace(/\.(?:html?|docx|pdf)$/i, "").replace(/[\p{Cc}]/gu, " ").trim();
        if (/\.pdf$/i.test(file.name)) {
          const title = Array.from(name).slice(0, 120).join("") || untitled.pdf;
          const { importPdf } = await import("./pdfRuntime");
          const envelope = await importPdf(file, id, title, signal);
          signal.throwIfAborted();
          return decodeDocument(await invoke<unknown>("import_pdf_document", envelope));
        }
        const content = await importContent(file, signal);
        const problem = contentProblem(content);
        if (problem) throw new Error(problem);
        const title = Array.from(name).slice(0, 120).join("") || untitled[content.kind];
        signal.throwIfAborted();
        return create(id, { title, content });
      });
    },
    openOffer(offer: ArtifactOffer, origin: ArtifactOrigin, trigger: HTMLElement, saveChat: () => Promise<boolean>) {
      returnFocus = trigger;
      const id = newId();
      void show(offer.title, async (signal) => {
        if (!await saveChat()) throw new Error("Save the chat before opening its artifact. Use Retry to try again.");
        let content: DocumentContent;
        if (offer.kind === "word") {
          const { wordBodyFromSafeHtml } = await import("./wordEditorSchema");
          const { html, omitted } = sanitizeWordHtml(offer.source);
          content = {
            kind: "word", schemaVersion: 1, body: wordBodyFromSafeHtml(html),
            warnings: omitted ? ["Unsupported formatting or links were omitted from the chat draft."] : [],
          };
        } else {
          content = { kind: "html", source: offer.source };
        }
        signal.throwIfAborted();
        return create(id, { title: offer.title, content }, origin);
      });
    },
  };
}

export function titleChange(raw: string, previous: string, kind: DocumentContent["kind"]) {
  const title = raw.trim() || untitled[kind];
  return validTitle(title) ? title : previous;
}

async function importContent(file: File, signal: AbortSignal): Promise<DocumentContent> {
  if (/\.docx$/i.test(file.name)) {
    if (file.size > maxDocxBytes) throw new Error("Word files must be 8 MiB or smaller.");
    const converted = await runWordWorker({ kind: "import", bytes: await file.arrayBuffer() }, signal);
    if (converted.kind !== "imported") throw new Error("The conversion did not return Word content.");
    const { wordBodyFromSafeHtml } = await import("./wordEditorSchema");
    return {
      kind: "word", schemaVersion: 1, body: wordBodyFromSafeHtml(converted.html), warnings: converted.warnings,
    };
  }
  if (!/\.html?$/i.test(file.name)) throw new Error("Choose a .pdf, .docx, .html, or .htm file.");
  if (file.size > maxHtmlBytes) throw new Error("HTML files must be 256 KiB or smaller.");
  const bytes = await file.arrayBuffer();
  try {
    return { kind: "html", source: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes) };
  } catch {
    throw new Error("Save the HTML file as UTF-8 and import it again.");
  }
}
