import { createEffect, createMemo, createSignal, For, Show } from "solid-js";
import { invoke, isTauri } from "@tauri-apps/api/core";

import Icon from "./Icon";
import { downloadMemoryExport, serializeMemoryExport } from "./memoryExport";

type Fields = { key: string; text: string; kind: "core" | "memory" };
type Memory = Fields & { id: number };
type Command = { name: "list_memories" } | ({ name: "add_memory" } & Fields)
  | ({ name: "update_memory"; id: number; expected: Fields } & Fields)
  | { name: "delete_memory"; id: number; expected: Fields };

function fieldsOf(memory: Memory): Fields {
  return { key: memory.key, text: memory.text, kind: memory.kind };
}

export default function MemorySettings(props: {
  automatic: boolean; onToggle: (value: boolean) => void; revision: number; onChanged: () => void;
}) {
  const [entries, setEntries] = createSignal<Memory[]>([]);
  const [busy, setBusy] = createSignal(false);
  const [ready, setReady] = createSignal(false);
  const [error, setError] = createSignal("");
  const [exporting, setExporting] = createSignal(false);
  const [exportMessage, setExportMessage] = createSignal<{ kind: "status" | "error"; text: string }>();
  const [draft, setDraft] = createSignal("");
  const [editing, setEditing] = createSignal<number>();
  const [key, setKey] = createSignal("");
  const [kind, setKind] = createSignal<Fields["kind"]>("memory");
  const [showEditor, setShowEditor] = createSignal(false);
  const core = createMemo(() => entries().filter(m => m.kind === "core"));
  const library = createMemo(() => entries().filter(m => m.kind === "memory"));
  const [query, setQuery] = createSignal("");
  const [limit, setLimit] = createSignal(30);
  const filtered = createMemo(() => {
    const search = query().trim().toLowerCase();
    return search ? library().filter(m => `${m.key} ${m.text}`.toLowerCase().includes(search)) : library();
  });
  let original: Fields | undefined;
  const [deleting, setDeleting] = createSignal<Memory>();
  let editor!: HTMLTextAreaElement;

  function edit(entry?: Memory, target?: Fields["kind"]) {
    setDraft(entry?.text ?? "");
    setEditing(entry?.id);
    original = entry ? fieldsOf(entry) : undefined;
    setKey(entry?.key ?? "");
    setKind(entry?.kind ?? target ?? "memory");
    setShowEditor(Boolean(entry || target));
    setDeleting(undefined);
    setError("");
    if (entry || target) queueMicrotask(() => editor?.focus());
  }

  async function run(command: Command) {
    if (busy()) return;
    setBusy(true);
    setError("");
    try {
      const { name, ...args } = command;
      const result = await invoke<unknown>(name, args);
      if (!Array.isArray(result) || !result.every((row): row is Memory =>
        row && Number.isSafeInteger(row.id) && typeof row.text === "string" && typeof row.key === "string"
        && (row.kind === "core" || row.kind === "memory"))) {
        throw new Error("Invalid memory data.");
      }
      setEntries(result);
      setReady(true);
      const current = result.find(entry => entry.id === editing());
      if (name === "list_memories" && original
        && (current?.text !== original.text || current.key !== original.key || current.kind !== original.kind)) {
        setEditing(undefined);
        original = undefined;
        setError("This memory changed while you were editing. Your draft is still here. Review the saved memories before adding it.");
      }
      if (name === "list_memories") {
        const pendingDelete = deleting();
        const currentDelete = pendingDelete && result.find(entry => entry.id === pendingDelete.id);
        if (pendingDelete && (!currentDelete || currentDelete.text !== pendingDelete.text
          || currentDelete.key !== pendingDelete.key || currentDelete.kind !== pendingDelete.kind)) {
          setDeleting(undefined);
          setError("This memory changed while you were about to delete it. Review the saved memories and try again.");
        }
      }
      if (name !== "list_memories") props.onChanged();
      if (name === "delete_memory") setDeleting(undefined);
      else if (name !== "list_memories") {
        setQuery("");
        edit();
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  }

  async function exportMemories() {
    if (exporting() || busy() || !entries().length) return;
    setExporting(true);
    setExportMessage(undefined);
    try {
      const contents = serializeMemoryExport(entries());
      if (isTauri()) {
        const saved = await invoke<unknown>("export_memories", new TextEncoder().encode(contents).buffer);
        if (saved !== true && saved !== false) throw new Error("The native save dialog returned an unexpected result.");
        if (saved) setExportMessage({ kind: "status", text: "Memories exported." });
      } else {
        downloadMemoryExport(contents);
        setExportMessage({ kind: "status", text: "Memories exported." });
      }
    } catch (reason) {
      setExportMessage({ kind: "error", text: reason instanceof Error ? reason.message : String(reason) });
    } finally {
      setExporting(false);
    }
  }

  let loadedRevision = -1;
  createEffect(() => {
    if (busy() || loadedRevision === props.revision) return;
    loadedRevision = props.revision;
    if (isTauri()) void run({ name: "list_memories" });
    else setError("Open the desktop app to manage memories.");
  });

  function row(entry: Memory) {
    return <article classList={{ "core-row": entry.kind === "core" }}>
      <div class="memory-pair"><strong>{entry.key.replace(/_/g, " ")}</strong><p>{entry.text}</p></div>
      <Show when={deleting()?.id === entry.id} fallback={<>
        <button class="icon-button" title="Edit" aria-label={`Edit ${entry.key}`} disabled={busy() || showEditor()}
          onClick={() => edit(entry)}><Icon name="edit" /></button>
        <button class="icon-button" title="Delete" aria-label={`Delete ${entry.key}`} disabled={busy() || showEditor()}
          onClick={() => setDeleting({ id: entry.id, ...fieldsOf(entry) })}><Icon name="trash" /></button>
      </>}>
        <button class="secondary-button" disabled={busy()} onClick={() => setDeleting(undefined)}>Cancel</button>
        <button class="secondary-button" disabled={busy()} onClick={() => {
          const snapshot = deleting();
          if (snapshot) void run({ name: "delete_memory", id: snapshot.id, expected: fieldsOf(snapshot) });
        }}>Confirm delete</button>
      </Show>
    </article>;
  }

  return <section class="memory-settings">
    <label class="memory-toggle">
      <span>Automatic memory<small>{props.automatic ? "Save and update details from messages without attachments." : "Saving is off. Existing memories are still available."}</small></span>
      <input type="checkbox" aria-label="Automatically save and update memories" checked={props.automatic} onChange={event => props.onToggle(event.currentTarget.checked)} />
    </label>
    <div class="memory-export">
      <button type="button" class="secondary-button" disabled={!ready() || busy() || exporting() || entries().length === 0}
        title={ready() && entries().length === 0 ? "No memories to export." : "Save a JSON copy of all core and saved memories"}
        onClick={() => void exportMemories()}>{exporting() ? "Exporting…" : "Export memories"}</button>
      <Show when={ready() && entries().length === 0}><small>No memories to export.</small></Show>
      <Show when={exportMessage()}>{(message) =>
        <p role={message().kind === "error" ? "alert" : "status"} classList={{ "memory-export-error": message().kind === "error" }}>{message().text}</p>}
      </Show>
    </div>
    <Show when={error()}><p role="alert">{error()}</p></Show>
    <Show when={ready()} fallback={busy() ? "Loading memories…" : null}>
      <Show when={showEditor()}><form onSubmit={event => {
        event.preventDefault();
        const id = editing();
        const expected = original;
        const fields = { key: key().trim(), text: draft().trim(), kind: kind() };
        if (!fields.text || !fields.key) return;
        if (id === undefined) void run({ name: "add_memory", ...fields });
        else if (expected) void run({ name: "update_memory", id, expected, ...fields });
      }}>
        <div class="memory-fields">
          <input aria-label="Memory key" placeholder="Key, e.g. occupation" value={key()} disabled={busy()}
            onInput={event => setKey(event.currentTarget.value)} />
          <select aria-label="Memory type" value={kind()} disabled={busy()}
            onChange={event => setKind(event.currentTarget.value === "core" ? "core" : "memory")}>
            <option value="core">Core memory</option>
            <option value="memory">Memory</option>
          </select>
        </div>
        <textarea aria-label="Memory value" ref={editor} rows="2" maxlength="500" disabled={busy()}
          placeholder="Value, e.g. software engineer"
          value={draft()} onInput={event => setDraft(event.currentTarget.value)} />
        <div class="memory-actions">
          <small>{draft().length} / 500</small>
            <button type="button" class="secondary-button" disabled={busy()} onClick={() => edit()}>Cancel</button>
          <button type="submit" class="primary-button"
            disabled={busy() || !draft().trim() || !key().trim()}>
            {editing() === undefined ? "Add memory" : "Save changes"}
          </button>
        </div>
      </form></Show>
      <section aria-label="Core memory">
        <header><Icon name="profile" /><strong>Core memory</strong>
          <button class="secondary-button" aria-label="Add core detail" disabled={showEditor() || busy()} onClick={() => edit(undefined, "core")}><Icon name="plus" /> Add</button>
        </header>
        <small>Included in every chat. Keep it to a few essential facts.</small>
        <div class="memory-list"><For each={core()} fallback={<p>Add your name, location or occupation.</p>}>{row}</For></div>
      </section>
      <section aria-label="Memory">
        <header><Icon name="book" /><strong>Memory</strong><small>{library().length}</small>
          <button class="secondary-button" aria-label="New memory" disabled={showEditor() || busy()} onClick={() => edit(undefined, "memory")}><Icon name="plus" /> Add</button>
        </header>
        <small>Wing searches these details when it needs more context.</small>
        <Show when={library().length > 0 || query()}>
          <input type="search" aria-label="Search memories" placeholder="Search memories" value={query()}
            onInput={event => { setQuery(event.currentTarget.value); setLimit(30); }} />
        </Show>
        <div class="memory-list"><For each={filtered().slice(0, limit())} fallback={<p>{library().length ? "No matches." : "Saved preferences and project details will appear here."}</p>}>{row}</For></div>
      <Show when={filtered().length > limit()}>
        <button class="secondary-button" onClick={() => setLimit(n => n + 30)}>Show more</button>
      </Show>
      </section>
    </Show>
  </section>;
}
