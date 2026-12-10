import { batch, createEffect, createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { Channel, invoke, isTauri } from "@tauri-apps/api/core";
import { decodeWorkspace, emptyWorkspace, folderTrail, isProvider, legacyStorageKey, providers, readLegacyWorkspace } from "./workspace";
import type { Chat, Connections, Folder, ModelOption, Provider, TurnEvent, TurnResult, Workspace } from "./workspace";
import A2uiMessage from "./A2uiMessage";
import ChatFolders from "./ChatFolders";
import Icon from "./Icon";
import "./App.css";

const harnesses = Object.values(providers);
// A resumed CLI may keep its original prompt. Bump this for incompatible prompt changes.
const chatPromptVersion = 3;

function newId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, "0")).join("");
}

const prompts = [
  { icon: "chat", title: "Explain a topic", prompt: "Explain why the Moon has phases in plain language." },
  { icon: "spark", title: "Compare two charts", prompt: "What's the difference between a pie chart and a bar graph? Show both using the same example." },
  { icon: "check", title: "Make a plan", prompt: "Help me make a realistic one-week plan to learn a new skill. Ask me which skill first." },
] as const;

function App() {
  const initial = emptyWorkspace;
  const desktop = isTauri();
  const [folders, setFolders] = createSignal(initial.folders);
  const [chats, setChats] = createSignal(initial.chats);
  const [paths, setPaths] = createSignal(initial.paths);
  const [connections, setConnections] = createSignal<Connections>(initial.connections);
  const [defaultProvider, setDefaultProvider] = createSignal(initial.defaultProvider);
  const [selectedProvider, setSelectedProvider] = createSignal(initial.view.provider);
  const [activeChat, setActiveChat] = createSignal<string | null>(null);
  const [draftFolder, setDraftFolder] = createSignal<string | null>(null);
  const [collapsedFolders, setCollapsedFolders] = createSignal(initial.view.collapsedFolders);
  const [drafts, setDrafts] = createSignal(initial.drafts);
  const [running, setRunning] = createSignal<Partial<Record<string, { text: string; phase: "streaming" | "stopping" | "saving" }>>>({});
  const [connecting, setConnecting] = createSignal<Partial<Record<Provider, boolean>>>({});
  const [connectionErrors, setConnectionErrors] = createSignal<Partial<Record<Provider, string>>>({});
  const [modelMenu, setModelMenu] = createSignal(false);
  const [modelSearch, setModelSearch] = createSignal("");
  const [sidebar, setSidebar] = createSignal(true);
  const [error, setError] = createSignal("");
  const [storageError, setStorageError] = createSignal("");
  const [storageReady, setStorageReady] = createSignal(!desktop);
  let settings!: HTMLDialogElement;
  let editor!: HTMLTextAreaElement;
  let transcriptEnd: HTMLDivElement | undefined;
  let modelPicker: HTMLDivElement | undefined;
  let modelTrigger: HTMLButtonElement | undefined;
  let revision = 0;
  let queuedWorkspace: Workspace | undefined;
  let saving: Promise<boolean> | undefined;
  let lastSaved: Workspace | undefined;

  const chat = createMemo(() => chats().find(({ id }) => id === activeChat()));
  const indexedFolders = createMemo(() => new Map(folders().map((folder) => [folder.id, folder])));
  const activeFolderId = () => {
    const item = chat();
    return item ? item.folderId : draftFolder();
  };
  const folder = createMemo(() => {
    const id = activeFolderId();
    return id === null ? undefined : indexedFolders().get(id);
  });
  const folderPath = createMemo(() => folderTrail(indexedFolders(), activeFolderId()).map(({ name }) => name).join(" / "));
  const newChatLabel = () => folder() ? `New chat in ${folder()?.name}` : "New chat";
  const connectedHarnesses = createMemo(() => harnesses.filter(({ id }) => connections()[id]));
  const preferredProvider = () => {
    const preferred = defaultProvider();
    return preferred && connections()[preferred] ? preferred : connectedHarnesses()[0]?.id ?? null;
  };
  const provider = () => {
    const selected = selectedProvider();
    return chat()?.provider ?? (selected && connections()[selected] ? selected : preferredProvider());
  };
  const connection = () => {
    const selected = provider();
    return selected ? connections()[selected] : undefined;
  };
  const model = () => {
    const item = chat();
    return item ? item.model : connection()?.model ?? null;
  };
  const modelName = () => {
    const selected = model();
    return selected ? connection()?.models.find(({ id }) => id === selected)?.name ?? selected : "CLI default";
  };
  const matchingModels = createMemo(() => {
    const query = modelSearch().trim().toLowerCase();
    return (connection()?.models ?? []).filter(({ id, name }) =>
      id.toLowerCase().includes(query) || name.toLowerCase().includes(query));
  });
  const draftKey = () => chat()?.id ?? `new:${activeFolderId() ?? ""}`;
  const draft = () => drafts()[draftKey()] ?? "";
  const currentRun = () => running()[chat()?.id ?? ""];
  const activeResponse = () => {
    const run = currentRun();
    return run?.phase === "saving" ? undefined : run;
  };
  const validModel = () => model() === null || connection()?.models.some(({ id }) => id === model());
  const canSend = () => Boolean(desktop && storageReady() && draft().trim() && !currentRun() && connection() && validModel());
  const connectHint = () => {
    const item = chat();
    if (!desktop) return "Open the desktop app to connect harnesses";
    return item ? `Connect ${providers[item.provider].name} in Settings to continue` : "Connect a harness in Settings to send";
  };
  const workspace = createMemo<Workspace>(() => ({
    folders: folders(), chats: chats(), drafts: drafts(), paths: paths(), connections: connections(), defaultProvider: defaultProvider(),
    view: { chatId: activeChat(), folderId: activeFolderId(), collapsedFolders: collapsedFolders(), provider: selectedProvider(), sidebar: sidebar() },
  }));

  createEffect(() => {
    if (desktop && storageReady()) {
      const snapshot = workspace();
      if (lastSaved) void saveWorkspace(snapshot);
      else lastSaved = snapshot;
    }
  });

  createEffect(() => {
    chat()?.messages.length;
    currentRun()?.text;
    queueMicrotask(() => transcriptEnd?.scrollIntoView({ block: "end" }));
  });

  createEffect(() => {
    if (!modelMenu()) return;
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !modelPicker?.contains(event.target)) setModelMenu(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    onCleanup(() => document.removeEventListener("pointerdown", closeOutside));
  });

  onMount(() => {
    if (desktop) focusComposer();
    void openWorkspace();
  });

  function focusComposer() {
    editor.focus({ preventScroll: true });
  }

  async function openWorkspace() {
    if (!desktop) return;
    setStorageError("");
    let loadTimer: ReturnType<typeof setTimeout> | undefined;
    try {
      const stored = await Promise.race([
        invoke<{ revision: number; workspace: unknown } | null>("load_workspace"),
        new Promise<never>((_, reject) => {
          loadTimer = setTimeout(() => reject(new Error("SQLite did not respond. Try opening the workspace again.")), 8_000);
        }),
      ]);
      let saved = emptyWorkspace;
      if (stored) {
        revision = stored.revision;
        saved = decodeWorkspace(stored.workspace);
      } else {
        const legacy = readLegacyWorkspace();
        if (legacy) {
          revision = await invoke<number>("save_workspace", { revision, workspace: legacy });
          saved = legacy;
          try {
            localStorage.removeItem(legacyStorageKey);
          } catch {
            // The SQLite copy is already committed.
          }
        }
      }
      // An edit made while SQLite was opening still needs its first save.
      if (Object.keys(drafts()).length) lastSaved = saved;
      batch(() => {
        setFolders(saved.folders);
        setChats(saved.chats);
        setPaths(saved.paths);
        setDrafts((typed) => ({ ...saved.drafts, ...typed }));
        setDefaultProvider(saved.defaultProvider);
        setConnections(saved.connections);
        setActiveChat(saved.view.chatId);
        setDraftFolder(saved.view.folderId);
        setCollapsedFolders(saved.view.collapsedFolders);
        setSelectedProvider(saved.view.provider);
        setSidebar(saved.view.sidebar);
        setStorageReady(true);
      });
    } catch (reason) {
      setStorageError(`Couldn't open the local workspace: ${String(reason)}`);
    } finally {
      clearTimeout(loadTimer);
    }
  }

  function saveWorkspace(snapshot: Workspace) {
    if (!saving && snapshot === lastSaved) return Promise.resolve(true);
    queuedWorkspace = snapshot;
    saving ??= writeWorkspace();
    return saving;
  }

  async function writeWorkspace() {
    try {
      while (queuedWorkspace) {
        const snapshot = queuedWorkspace;
        queuedWorkspace = undefined;
        if (snapshot === lastSaved) continue;
        revision = await invoke<number>("save_workspace", { revision, workspace: snapshot });
        lastSaved = snapshot;
      }
      setStorageError("");
      return true;
    } catch (reason) {
      queuedWorkspace = undefined;
      setStorageError(`Couldn't save the local workspace: ${String(reason)}`);
      return false;
    } finally {
      saving = undefined;
    }
  }

  async function connect(id: Provider) {
    if (!desktop || !storageReady() || connecting()[id]) return;
    setConnecting((pending) => ({ ...pending, [id]: true }));
    setConnectionErrors((previous) => ({ ...previous, [id]: undefined }));
    try {
      const models = await invoke<ModelOption[]>("connect_provider", {
        provider: id, executable: paths()[id], folder: chat()?.workingDirectory,
      });
      if (!models.length) throw new Error("The CLI did not report any available models.");
      const preferred = preferredProvider();
      batch(() => {
        setConnections((previous) => ({ ...previous, [id]: { models, model: previous[id]?.model ?? null } }));
        if (!preferred) {
          setDefaultProvider(id);
          setSelectedProvider(id);
        }
      });
      if (!await saveWorkspace(workspace())) {
        setConnectionErrors((previous) => ({ ...previous, [id]: "Could not save this connection to SQLite." }));
      }
    } catch (reason) {
      setConnectionErrors((previous) => ({ ...previous, [id]: String(reason) }));
    } finally {
      setConnecting((pending) => ({ ...pending, [id]: false }));
    }
  }

  function disconnect(id: Provider) {
    batch(() => {
      setConnections(({ [id]: _, ...remaining }) => remaining);
      setConnectionErrors((previous) => ({ ...previous, [id]: undefined }));
      if (defaultProvider() === id) setDefaultProvider(null);
      if (selectedProvider() === id) setSelectedProvider(null);
      setModelMenu(false);
    });
  }

  function chooseModel(id: string | null) {
    const item = chat();
    const selected = provider();
    const current = connection();
    if (!selected || !current || currentRun()) return;
    if (item) updateChat(item.id, (previous) => ({ ...previous, model: id }));
    else setConnections((previous) => ({ ...previous, [selected]: { ...current, model: id } }));
    setModelMenu(false);
    focusComposer();
  }

  function newChat(folderId: string | null) {
    batch(() => {
      setActiveChat(null);
      setDraftFolder(folderId);
      revealFolder(folderId);
      setSelectedProvider(preferredProvider());
      setModelMenu(false);
    });
    setError("");
    focusComposer();
  }

  function openChat(item: Chat) {
    batch(() => {
      setActiveChat(item.id);
      revealFolder(item.folderId);
      setModelMenu(false);
    });
    setError("");
    focusComposer();
  }

  function revealFolder(folderId: string | null) {
    if (folderId === null || !collapsedFolders().length) return;
    const trail = new Set(folderTrail(indexedFolders(), folderId).map(({ id }) => id));
    setCollapsedFolders((items) => items.filter((id) => !trail.has(id)));
  }

  function toggleFolder(id: string) {
    setCollapsedFolders((items) => items.includes(id) ? items.filter((item) => item !== id) : [...items, id]);
  }

  function createFolder(item: Pick<Folder, "name" | "icon" | "parentId">) {
    batch(() => {
      setFolders((items) => [...items, { id: newId(), ...item }]);
      revealFolder(item.parentId);
    });
  }

  function renameFolder(id: string, changes: Pick<Folder, "name" | "icon">) {
    setFolders((items) => items.map((item) => item.id === id ? { ...item, ...changes } : item));
  }

  function deleteFolder(id: string) {
    const item = indexedFolders().get(id);
    if (!item) return;
    const { parentId } = item;
    batch(() => {
      setFolders((items) => items.filter((folder) => folder.id !== id)
        .map((folder) => folder.parentId === id ? { ...folder, parentId } : folder));
      setChats((items) => items.map((chat) => chat.folderId === id ? { ...chat, folderId: parentId } : chat));
      setCollapsedFolders((items) => items.filter((folderId) => folderId !== id));
      setDrafts(({ [`new:${id}`]: _, ...remaining }) => remaining);
      if (draftFolder() === id) setDraftFolder(parentId);
      revealFolder(parentId);
    });
  }

  function moveChat(id: string, folderId: string | null) {
    if (folderId !== null && !indexedFolders().has(folderId)) return;
    batch(() => {
      updateChat(id, (item) => item.folderId === folderId ? item : { ...item, folderId });
      revealFolder(folderId);
    });
  }

  function updateChat(id: string, update: (item: Chat) => Chat) {
    setChats((items) => items.map((item) => item.id === id ? update(item) : item));
  }

  function updateDraft(text: string) {
    const key = draftKey();
    setDrafts(({ [key]: _, ...drafts }) => text ? { ...drafts, [key]: text } : drafts);
  }

  async function send() {
    const selected = provider();
    if (!selected || !canSend()) return;
    const text = draft().trim();
    const executable = paths()[selected];
    const current = chat();
    const item: Chat = current ?? {
      id: newId(), title: Array.from(text.replace(/\s+/g, " ")).slice(0, 58).join(""),
      folderId: activeFolderId(), workingDirectory: null, provider: selected, model: model(), sessionId: null, messages: [],
    };
    const { id } = item;
    const sessionId = item.chatPromptVersion === chatPromptVersion ? item.sessionId : null;
    const history = sessionId ? [] : item.messages
      .filter(({ role }) => role !== "notice")
      .slice(-12)
      .map(({ role, text }) => ({ role, text: Array.from(text).slice(-1_500).join("") }));
    const prompt = history.length
      ? `Recent chat history for context (JSON):\n${JSON.stringify(history)}\n\nCurrent user message:\n${text}`
      : text;
    batch(() => {
      setError("");
      updateDraft("");
      setChats((items) => [
        { ...item, messages: [...item.messages, { role: "user", text }] },
        ...items.filter((other) => other.id !== id),
      ]);
      setActiveChat(id);
      setRunning((items) => ({ ...items, [id]: { text: "", phase: "streaming" } }));
    });

    try {
      if (!await saveWorkspace(workspace())) throw new Error("The message wasn't sent because TNIA couldn't save it to SQLite.");
      if (running()[id]?.phase === "stopping") {
        updateChat(id, (previous) => ({
          ...previous, messages: [...previous.messages, { role: "notice", text: "Response stopped." }],
        }));
        return;
      }

      const events = new Channel<TurnEvent>();
      events.onmessage = (event) => {
        if (event.kind === "session") {
          updateChat(id, (previous) => ({ ...previous, sessionId: event.id, chatPromptVersion }));
        } else {
          setRunning((items) => {
            const pending = items[id];
            if (!pending || pending.phase === "saving") return items;
            return { ...items, [id]: { ...pending, text: pending.text + event.text } };
          });
        }
      };

      const result = await invoke<TurnResult>("run_turn", {
        request: {
          id, provider: selected, prompt, folder: item.workingDirectory,
          sessionId, executable, model: item.model,
        },
        events,
      });
      updateChat(id, (previous) => ({
        ...previous,
        ...(result.sessionId ? { sessionId: result.sessionId, chatPromptVersion } : {}),
        messages: [
          ...previous.messages,
          ...(result.text ? [{ role: "assistant" as const, text: result.text }] : []),
          ...(result.notice ? [{ role: "notice" as const, text: result.notice }] : []),
        ],
      }));
    } catch (reason) {
      const partial = running()[id]?.text;
      updateChat(id, (previous) => ({
        ...previous,
        messages: [
          ...previous.messages,
          ...(partial ? [{ role: "assistant" as const, text: partial }] : []),
          { role: "notice", text: String(reason) },
        ],
      }));
    } finally {
      setRunning((items) => ({ ...items, [id]: { text: "", phase: "saving" } }));
      await saveWorkspace(workspace());
      setRunning(({ [id]: _, ...rest }) => rest);
    }
  }

  async function stop() {
    const id = activeChat();
    const pending = currentRun();
    if (!id || !pending || pending.phase !== "streaming") return;
    setRunning((items) => ({ ...items, [id]: { ...pending, phase: "stopping" } }));
    try {
      await invoke("stop_turn", { id });
    } catch (reason) {
      setError(String(reason));
      setRunning((items) => {
        const pending = items[id];
        return pending?.phase === "stopping" ? { ...items, [id]: { ...pending, phase: "streaming" } } : items;
      });
    }
  }

  function openSettings() {
    if (!storageReady()) return;
    setModelMenu(false);
    settings.showModal();
  }

  return (
    <div class="app-shell" onDragOver={(event) => {
      if (!event.defaultPrevented) {
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = "none";
      }
    }} onDrop={(event) => event.preventDefault()}>
      <Show when={sidebar()}>
        <aside class="sidebar" aria-label="Workspace navigation">
          <div class="sidebar-top">
            <div class="brand"><span class="brand-mark"><Icon name="terminal" /></span><strong>TNIA</strong></div>
            <button class="icon-button" title="Hide sidebar" aria-label="Hide sidebar" onClick={() => setSidebar(false)}><Icon name="sidebar" /></button>
          </div>
          <button class="sidebar-action" title={newChatLabel()} disabled={!storageReady()}
            onClick={() => newChat(activeFolderId())}><Icon name="edit" /><span>{newChatLabel()}</span></button>
          <nav class="sidebar-scroll">
            <ChatFolders folders={folders()} chats={chats()} selectedFolder={activeFolderId()} selectedChat={activeChat()}
              collapsed={collapsedFolders()} ready={storageReady()} onToggle={toggleFolder} onNewChat={newChat}
              onOpenChat={openChat} onCreate={createFolder} onRename={renameFolder} onDelete={deleteFolder} onMoveChat={moveChat} />
          </nav>
          <div class="sidebar-footer">
            <button class="nav-item" disabled={!storageReady()} onClick={openSettings}><Icon name="settings" /> Settings</button>
          </div>
        </aside>
      </Show>

      <main class="workspace" classList={{ "has-chat": Boolean(chat()) }}>
        <header class="topbar">
          <div class="breadcrumb">
            <Show when={!sidebar()}>
              <button class="icon-button" aria-label="Show sidebar" title="Show sidebar" onClick={() => setSidebar(true)}><Icon name="sidebar" /></button>
            </Show>
            <Show when={folder()} fallback={<span>Workspace</span>}>
              {(item) => <><Icon name={item().icon} /><span title={folderPath()}>{folderPath()}</span></>}
            </Show>
            <span aria-hidden="true">/</span>
            <strong>{chat()?.title ?? "New chat"}</strong>
          </div>
          <div class="topbar-actions">
            <Show when={connection()}>
              <div class="composer-context">
                <label class="harness-picker">
                  <Icon name="terminal" />
                  <select aria-label="Chat harness" value={provider() ?? ""} disabled={Boolean(chat())} onChange={(event) => {
                    const value = event.currentTarget.value;
                    if (isProvider(value) && connections()[value]) {
                      setSelectedProvider(value);
                      setModelMenu(false);
                      focusComposer();
                    }
                  }}>
                    <For each={connectedHarnesses()}>{(item) => <option value={item.id}>{item.name}</option>}</For>
                  </select>
                </label>
                <div class="model-picker" ref={modelPicker}
                  onFocusOut={(event) => {
                    if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) {
                      setModelMenu(false);
                    }
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Escape" && modelMenu()) {
                      event.preventDefault();
                      setModelMenu(false);
                      modelTrigger?.focus();
                    }
                  }}>
                  <button ref={modelTrigger} class="model-trigger" type="button" aria-label={`Chat model: ${modelName()}`}
                    aria-expanded={modelMenu()} aria-controls="chat-model-menu" disabled={Boolean(currentRun())}
                    title={modelName()} onClick={() => {
                      setModelSearch("");
                      setModelMenu(!modelMenu());
                    }}>
                    {modelName()} <Icon name="chevron" />
                  </button>
                  <Show when={modelMenu()}>
                    <div class="model-menu" id="chat-model-menu">
                      <input type="search" aria-label="Search models" placeholder="Search models…" value={modelSearch()}
                        ref={(element) => queueMicrotask(() => element.focus())}
                        onInput={(event) => setModelSearch(event.currentTarget.value)}
                        onKeyDown={(event) => {
                          if (event.key !== "Enter" || event.isComposing) return;
                          event.preventDefault();
                          if (!modelSearch().trim()) {
                            chooseModel(null);
                            return;
                          }
                          const first = matchingModels()[0];
                          if (first) chooseModel(first.id);
                        }} />
                      <div class="model-options" aria-label="Models">
                        <Show when={!modelSearch().trim()}>
                          <button class="model-option" type="button" aria-pressed={model() === null}
                            onClick={() => chooseModel(null)}>CLI default</button>
                        </Show>
                        <For each={matchingModels()} fallback={<p>No matching models.</p>}>{(option) =>
                          <button class="model-option" type="button" aria-pressed={model() === option.id}
                            onClick={() => chooseModel(option.id)}>
                            <span>{option.name}</span>
                            <Show when={option.name !== option.id}><small>{option.id}</small></Show>
                          </button>
                        }</For>
                      </div>
                    </div>
                  </Show>
                </div>
              </div>
            </Show>
            <Show when={!sidebar()}>
              <button class="icon-button" title={newChatLabel()} aria-label={newChatLabel()} disabled={!storageReady()}
                onClick={() => newChat(activeFolderId())}><Icon name="edit" /></button>
            </Show>
            <button class="icon-button" title="Provider settings" aria-label="Provider settings" disabled={!storageReady()} onClick={openSettings}><Icon name="settings" /></button>
          </div>
        </header>
        <Show when={chat()} fallback={
          <section class="empty-state">
            <span class="empty-mark"><Icon name="chat" /></span>
            <div class="empty-copy">
              <h1>{folder()?.name ?? "What would you like to explore?"}</h1>
              <p>{!connection()
                ? "Connect an installed CLI to start chatting with the account you already use."
                : folder()
                  ? "New chats you start here are saved in this folder."
                  : "Ask a question, work through a plan, or see an idea as a chart."}</p>
            </div>
            <Show when={connection()} fallback={
              <button type="button" class="empty-connect" disabled={!storageReady()} onClick={openSettings}>
                <Icon name="settings" /> Connect a provider
              </button>
            }>
              <div class="suggestions">
                <For each={prompts}>{(item) =>
                  <button type="button" class="suggestion" disabled={!storageReady()}
                    onClick={() => { updateDraft(item.prompt); focusComposer(); }}><Icon name={item.icon} />{item.title}</button>
                }</For>
              </div>
            </Show>
          </section>
        }>
          {(item) =>
            <div class="chat-scroll">
              <div class="transcript" aria-label="Chat transcript" role="log">
                <For each={item().messages}>{(message) =>
                  <article class={`message message-${message.role}`}>
                    <div class="message-label">{message.role === "assistant" ? providers[item().provider].name : message.role === "user" ? "You" : "Run status"}</div>
                    <Show when={message.role === "assistant"} fallback={<div class="message-text">{message.text}</div>}>
                      <A2uiMessage text={message.text} />
                    </Show>
                  </article>
                }</For>
                <Show when={activeResponse()}>
                  {(run) => <article class="message message-assistant">
                    <div class="message-label">{providers[item().provider].name}</div>
                    <A2uiMessage text={run().text || (run().phase === "stopping" ? "Stopping…" : "Working…")} streaming />
                  </article>}
                </Show>
                <div ref={transcriptEnd} />
              </div>
            </div>
          }
        </Show>
        <div class="composer-area">
          <Show when={error() || storageError()}>
            <div class="workspace-error" role="alert">
              {error() || storageError()}
              <Show when={!storageReady() && storageError()}>
                {" "}<button type="button" onClick={() => void openWorkspace()}>Retry</button>
              </Show>
            </div>
          </Show>
          <form class="composer" onSubmit={(event) => { event.preventDefault(); void send(); }}>
            <textarea ref={editor} aria-label="Message" placeholder="Ask a question or start a conversation…" rows={2}
              value={draft()} onInput={(event) => updateDraft(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey && !event.isComposing && canSend()) {
                  event.preventDefault();
                  void send();
                }
              }} />
            <div class="composer-toolbar">
              <div class="composer-context">
                <Show when={folder()}>{(item) => <span title={folderPath()}><Icon name={item().icon} /> {item().name}</span>}</Show>
              </div>
              <Show when={activeResponse()} fallback={<button class="send-button" type="submit" aria-label="Send message" title="Send message" disabled={!canSend()}><Icon name="arrow" /></button>}>
                {(run) => <button class="send-button" type="button" aria-label="Stop response" title="Stop response" disabled={run().phase === "stopping"} onClick={stop}><Icon name="stop" /></button>}
              </Show>
            </div>
          </form>
          <div class="composer-note">
            <Show when={connection()} fallback={
              <button type="button" disabled={!storageReady()} onClick={openSettings}>
                {connectHint()}
              </button>
            }>
              {validModel() ? "Runs through your local CLI" : "Choose an available model to send"}
            </Show>
          </div>
        </div>
      </main>

      <dialog class="modal" ref={settings} aria-labelledby="settings-title" onClose={focusComposer}>
        <div class="modal-header">
          <div><h2 id="settings-title">Provider settings</h2><p>Install a supported CLI and sign in there first. TNIA uses that same account.</p></div>
          <button class="icon-button" aria-label="Close settings" onClick={() => settings.close()}><Icon name="close" /></button>
        </div>
        <form onSubmit={(event) => event.preventDefault()}>
          <div class="modal-body">
            <Show when={connectedHarnesses().length > 1}>
            <label class="field"><span>Default harness for new chats</span>
              <select value={preferredProvider() ?? ""} onChange={(event) => {
                const value = event.currentTarget.value;
                if (isProvider(value)) {
                  batch(() => {
                    setDefaultProvider(value);
                    if (!chat()) setSelectedProvider(value);
                  });
                }
              }}>
                <For each={connectedHarnesses()}>{(item) => <option value={item.id}>{item.name}</option>}</For>
              </select>
            </label>
            </Show>
            <div class="provider-list">
              <For each={harnesses}>{(item) => {
                const connected = () => connections()[item.id];
                const pending = () => Boolean(connecting()[item.id]);
                return (
                  <section class="provider-card">
                    <div class="provider-heading">
                      <strong>{item.name}</strong>
                      <div class="provider-tools">
                        <Show when={connected()} fallback={
                          <button class="secondary-button" type="button" disabled={!desktop || pending()}
                            aria-label={`Connect ${item.name}`} onClick={() => void connect(item.id)}>
                            {pending() ? "Connecting…" : "Connect"}
                          </button>
                        }>
                          <span class="provider-status ready">Connected</span>
                        </Show>
                      </div>
                    </div>
                    <p>{item.description}</p>
                    <label class="field">
                      <span>Executable path (optional)</span>
                      <input value={paths()[item.id] ?? ""} placeholder={item.binary} readOnly={Boolean(connected()) || pending()} onInput={(event) => {
                        const path = event.currentTarget.value;
                        setPaths((previous) => ({ ...previous, [item.id]: path }));
                        setConnectionErrors((previous) => ({ ...previous, [item.id]: undefined }));
                      }} />
                    </label>
                    <Show when={connected()}>
                      <div class="provider-tools">
                        <button class="secondary-button" type="button" disabled={!desktop || pending()}
                          aria-label={`Refresh ${item.name} models`} onClick={() => void connect(item.id)}>
                          {pending() ? "Refreshing…" : "Refresh models"}
                        </button>
                        <button class="secondary-button" type="button" disabled={!desktop || pending()}
                          aria-label={`Disconnect ${item.name}`} onClick={() => disconnect(item.id)}>Disconnect</button>
                      </div>
                    </Show>
                    <Show when={connectionErrors()[item.id]}>
                      <p class="workspace-error" role="alert">{connectionErrors()[item.id]}</p>
                    </Show>
                  </section>
                );
              }}</For>
            </div>
          </div>
          <div class="modal-footer">
            <button class="primary-button" type="button" onClick={() => settings.close()}>Done</button>
          </div>
        </form>
      </dialog>
    </div>
  );
}

export default App;
