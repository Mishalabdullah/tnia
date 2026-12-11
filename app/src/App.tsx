import { batch, createEffect, createMemo, createSignal, For, onCleanup, onMount, Show } from "solid-js";
import { Channel, invoke, isTauri } from "@tauri-apps/api/core";
import { decodeWorkspace, emptyWorkspace, folderTrail, isProvider, legacyStorageKey, providers, readLegacyWorkspace } from "./workspace";
import type { Chat, ChatMessage, Connections, Folder, ModelOption, Provider, TurnEvent, TurnResult, Workspace } from "./workspace";
import ChatFolders from "./ChatFolders";
import ChatTranscript from "./ChatTranscript";
import { firstHtmlOffer, hasArtifactOffer, omitArtifactBodies } from "./documents/artifactOffer";
import { DocumentPane } from "./documents/DocumentPane";
import { createDocumentStore } from "./documents/store";
import { newId } from "./localId";
import { prepareAttachment, type AttachmentJob, type AttachmentRef } from "./attachments";
import Icon from "./Icon";
import AttachmentImage from "./AttachmentImage";
import "./App.css";

const availableProviders = Object.values(providers);
type ActiveResponse = { text: string; phase: "streaming" | "stopping" };
type RunningResponse = ActiveResponse | { text: ""; phase: "saving" };
// A resumed CLI may keep its original prompt. Bump this for incompatible prompt changes.
const chatPromptVersion = 8;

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
  const chatSelectionEpoch = createMemo((previous: number) => { activeChat(); return previous + 1; }, 0);
  const [draftFolder, setDraftFolder] = createSignal<string | null>(null);
  const [collapsedFolders, setCollapsedFolders] = createSignal(initial.view.collapsedFolders);
  const [drafts, setDrafts] = createSignal(initial.drafts);
  const [draftAttachments, setDraftAttachments] = createSignal<Record<string, AttachmentRef[]>>({});
  const [attachmentJobs, setAttachmentJobs] = createSignal<Record<string, AttachmentJob[]>>({});
  const [imageConsent, setImageConsent] = createSignal(false);
  const imports = new Map<string, AbortController>();
  onCleanup(() => { for (const controller of imports.values()) controller.abort(); });
  const [running, setRunning] = createSignal<Partial<Record<string, RunningResponse>>>({});
  const [connecting, setConnecting] = createSignal<Partial<Record<Provider, boolean>>>({});
  const [connectionErrors, setConnectionErrors] = createSignal<Partial<Record<Provider, string>>>({});
  const [modelMenu, setModelMenu] = createSignal(false);
  const [modelMenuHeight, setModelMenuHeight] = createSignal(340);
  const [modelSearch, setModelSearch] = createSignal("");
  const [sidebar, setSidebar] = createSignal(true);
  const [documentWidth, setDocumentWidth] = createSignal(480);
  const [expandedDocument, setExpandedDocument] = createSignal(false);
  const [error, setError] = createSignal("");
  const [storageError, setStorageError] = createSignal("");
  const [storageReady, setStorageReady] = createSignal(!desktop);
  const documents = createDocumentStore(async (summary, origin) => {
    const owner = chats().find((item) => item.id === origin.chatId);
    if (!owner?.messages.some((message) => message.role === "assistant" && message.artifactId === origin.messageId)) {
      throw new Error("The owning chat is unavailable. Your original draft is still backed up.");
    }
    updateChat(origin.chatId, (chat) => ({
      ...chat, messages: chat.messages.map((message) => message.role === "assistant" && message.artifactId === origin.messageId
        ? { ...message, recoveryCopies: [...(message.recoveryCopies ?? []), summary] } : message),
    }));
    if (!await saveWorkspace(workspace())) throw new Error("Save the chat before closing this recovery copy. Your original draft is still backed up.");
  });
  let settings!: HTMLDialogElement;
  let settingsTrigger: HTMLElement | undefined;
  let editor!: HTMLTextAreaElement;
  let attachmentPicker!: HTMLInputElement;
  let stopButton: HTMLButtonElement | undefined;
  let sidebarToggle: HTMLButtonElement | undefined;
  let modelPicker: HTMLDivElement | undefined;
  let modelTrigger: HTMLButtonElement | undefined;
  let modelInput: HTMLInputElement | undefined;
  let modelOptions: HTMLDivElement | undefined;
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
  const connectedProviders = createMemo(() => availableProviders.filter(({ id }) => connections()[id]));
  const preferredProvider = () => {
    const preferred = defaultProvider();
    return preferred && connections()[preferred] ? preferred : connectedProviders()[0]?.id ?? null;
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
  const attachments = () => draftAttachments()[draftKey()] ?? [];
  const jobs = () => attachmentJobs()[draftKey()] ?? [];
  const omittedEarlierAttachments = () => {
    const current = chat();
    return current && !(current.chatPromptVersion === chatPromptVersion && current.sessionId)
      && current.messages.some((message) => message.role === "user" && message.attachments?.length);
  };
  const hasImages = () => attachments().some((item) => item.kind === "image");
  const attachmentLimit = () => attachments().filter((item) => item.kind === "image").length > 4
    ? "Attach at most 4 images per message."
    : attachments().reduce((total, item) => total + item.byteLength, 0) > 32 * 1024 * 1024
      ? "Attachments must total at most 32 MiB per message." : "";
  const imageGate = () => !hasImages() ? "" : provider() === "antigravity"
    ? "Antigravity is text-only. Remove images or choose another provider."
    : provider() === "claude" ? "Claude image delivery is not locally verified. Choose Codex or OpenCode."
    : !imageConsent() ? "Model vision support is unknown. Confirm image delivery below." : "";
  createEffect(() => { draftKey(); provider(); model(); setImageConsent(false); });
  const currentRun = () => running()[chat()?.id ?? ""];
  const activeResponse = () => {
    const run = currentRun();
    return run?.phase === "saving" ? undefined : run;
  };
  const validModel = () => model() === null || connection()?.models.some(({ id }) => id === model());
  const canSend = () => Boolean(desktop && storageReady() && (draft().trim() || attachments().length)
    && !jobs().length && !imageGate() && !attachmentLimit() && !currentRun() && connection() && validModel());
  const providerName = () => {
    const id = provider();
    return id ? providers[id].name : "";
  };
  const workspace = createMemo<Workspace>(() => ({
    folders: folders(), chats: chats(), drafts: drafts(), draftAttachments: draftAttachments(), paths: paths(), connections: connections(), defaultProvider: defaultProvider(),
    view: { chatId: activeChat(), folderId: activeFolderId(), collapsedFolders: collapsedFolders(), provider: selectedProvider(), sidebar: sidebar(), documentWidth: documentWidth() },
  }));

  createEffect(() => {
    if (desktop && storageReady()) {
      const snapshot = workspace();
      if (lastSaved) void saveWorkspace(snapshot);
      else lastSaved = snapshot;
    }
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
    void openWorkspace();
    const protectUnbackedDraft = (event: BeforeUnloadEvent) => {
      if (documents.hasUnprotectedDraft()) {
        event.preventDefault();
        event.returnValue = true;
      }
    };
    window.addEventListener("beforeunload", protectUnbackedDraft);
    onCleanup(() => window.removeEventListener("beforeunload", protectUnbackedDraft));
  });

  function focusComposer() {
    editor.focus({ preventScroll: true });
  }

  function toggleSidebar() {
    setSidebar(!sidebar());
    queueMicrotask(() => sidebarToggle?.focus({ preventScroll: true }));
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
        setDraftAttachments((typed) => ({ ...saved.draftAttachments, ...typed }));
        setDefaultProvider(saved.defaultProvider);
        setConnections(saved.connections);
        setActiveChat(saved.view.chatId);
        setDraftFolder(saved.view.folderId);
        setCollapsedFolders(saved.view.collapsedFolders);
        setSelectedProvider(saved.view.provider);
        setSidebar(saved.view.sidebar);
        setDocumentWidth(saved.view.documentWidth ?? 480);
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

  function openModelMenu() {
    if (!connection() || currentRun()) return;
    const top = modelTrigger?.closest("form")?.getBoundingClientRect().top ?? 356;
    setModelMenuHeight(Math.max(80, Math.min(340, top - 16)));
    setModelSearch("");
    setModelMenu(true);
  }

  function navigateModels(event: KeyboardEvent) {
    if (event.isComposing || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
    const options = Array.from(modelOptions?.querySelectorAll("button") ?? []);
    if (!options.length) return;
    event.preventDefault();
    const selected = options.findIndex((option) => option === event.target);
    if (selected === -1) {
      const edge = event.key === "ArrowDown" ? options[0] : options[options.length - 1];
      edge?.focus();
    } else if (event.key === "ArrowUp") {
      (options[selected - 1] ?? modelInput)?.focus();
    } else {
      options[selected + 1]?.focus();
    }
  }

  function newChat(folderId: string | null) {
    if (documents.pane().kind !== "closed") documents.close(false);
    batch(() => {
      setActiveChat(null);
      setDraftFolder(folderId);
      revealFolder(folderId);
      setSelectedProvider(preferredProvider());
      setModelMenu(false);
    });
    setError("");
    if (connection()) focusComposer();
  }

  function openChat(item: Chat) {
    if (documents.pane().kind !== "closed") documents.close(false);
    batch(() => {
      setActiveChat(item.id);
      revealFolder(item.folderId);
      setModelMenu(false);
    });
    setError("");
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

  function removeAttachment(key: string, id: string) {
    imports.get(id)?.abort(new Error("Attachment removed."));
    imports.delete(id);
    setAttachmentJobs((all) => ({ ...all, [key]: (all[key] ?? []).filter((item) => item.id !== id) }));
    setDraftAttachments((all) => ({ ...all, [key]: (all[key] ?? []).filter((item) => item.id !== id) }));
  }

  async function attachFile(file: File, key: string) {
    const id = newId();
    if ((draftAttachments()[key]?.length ?? 0) + (attachmentJobs()[key]?.length ?? 0) >= 8) {
      setError("Attach at most 8 files per message."); return;
    }
    const controller = new AbortController();
    imports.set(id, controller);
    setAttachmentJobs((all) => ({ ...all, [key]: [...(all[key] ?? []), { id, name: file.name, kind: "pending" }] }));
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      const interrupted = new Promise<never>((_, reject) => {
        controller.signal.addEventListener("abort", () => reject(controller.signal.reason), { once: true });
        timeout = setTimeout(() => controller.abort(new Error("Attachment preparation took too long. Try a smaller file.")), 25_000);
      });
      const reference = await Promise.race([prepareAttachment(file, controller.signal), interrupted]);
      if (imports.get(id) !== controller) return;
      batch(() => {
        setDraftAttachments((all) => ({ ...all, [key]: [...(all[key] ?? []), reference] }));
        setAttachmentJobs((all) => ({ ...all, [key]: (all[key] ?? []).filter((item) => item.id !== id) }));
      });
    } catch (reason) {
      if (imports.get(id) === controller) setAttachmentJobs((all) => ({
        ...all, [key]: (all[key] ?? []).map((item) => item.id === id
          ? { id, name: file.name, kind: "error", message: reason instanceof Error ? reason.message : String(reason) } : item),
      }));
    } finally { clearTimeout(timeout); imports.delete(id); }
  }

  async function send() {
    const selected = provider();
    if (!selected || !canSend()) return;
    const text = draft().trim();
    const capturedDraft = draft();
    const capturedKey = draftKey();
    const capturedAttachments = attachments().slice();
    const capturedConsent = imageConsent();
    const executable = paths()[selected];
    const current = chat();
    const item: Chat = current ?? {
      id: newId(), title: Array.from((text || capturedAttachments[0]?.name || "Attachments").replace(/\s+/g, " ")).slice(0, 58).join(""),
      folderId: activeFolderId(), workingDirectory: null, provider: selected, model: model(), sessionId: null, messages: [],
    };
    const { id } = item;
    const sessionId = item.chatPromptVersion === chatPromptVersion ? item.sessionId : null;
    const history = sessionId ? [] : item.messages
      .filter(({ role }) => role !== "notice")
      .slice(-12)
      .map((message) => ({
        role: message.role,
        text: Array.from(message.role === "assistant" && message.artifactId
          ? omitArtifactBodies(message.text) : message.text).slice(-1_500).join(""),
        ...(message.role === "user" && message.attachments?.length ? {
          attachments: message.attachments.map(({ name, kind }) => ({
            name, kind, content: "Not resent in this new session. Ask the user to reattach if needed.",
          })),
        } : {}),
      }));
    const prompt = history.length
      ? `Recent chat history for context (JSON):\n${JSON.stringify(history)}\n\nCurrent user message:\n${text}`
      : text || "Please review the attached files.";
    const submittedMessage: ChatMessage = { role: "user", text, attachments: capturedAttachments };
    let persisted = false;
    batch(() => {
      setError("");
      if (!current) {
        setDrafts(({ [capturedKey]: _, ...all }) => ({ ...all, [id]: capturedDraft }));
        setDraftAttachments(({ [capturedKey]: _, ...all }) => ({ ...all, [id]: capturedAttachments }));
      }
      setChats((items) => [
        { ...item, messages: [...item.messages, submittedMessage] },
        ...items.filter((other) => other.id !== id),
      ]);
      setActiveChat(id);
      setRunning((items) => ({ ...items, [id]: { text: "", phase: "streaming" } }));
    });
    const selectedEpoch = chatSelectionEpoch();
    const startingPane = documents.pane();
    let website: { result: NonNullable<ReturnType<typeof firstHtmlOffer>>; messageId: string } | undefined;

    try {
      if (!await saveWorkspace(workspace())) throw new Error("The message wasn't sent because TNIA couldn't save it to SQLite.");
      persisted = true;
      batch(() => {
        setDrafts((all) => all[id] === capturedDraft ? { ...all, [id]: "" } : all);
        const sent = new Set(capturedAttachments.map((attachment) => attachment.id));
        setDraftAttachments((all) => ({ ...all, [id]: (all[id] ?? []).filter((attachment) => !sent.has(attachment.id)) }));
      });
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
          attachmentIds: capturedAttachments.map((attachment) => attachment.id), imageConsent: capturedConsent,
        },
        events,
      });
      const artifactId = !result.notice && running()[id]?.phase === "streaming"
        && hasArtifactOffer(result.text) ? newId() : undefined;
      const html = artifactId && firstHtmlOffer(result.text);
      if (html && artifactId) website = { result: html, messageId: artifactId };
      updateChat(id, (previous) => ({
        ...previous,
        ...(result.sessionId ? { sessionId: result.sessionId, chatPromptVersion } : {}),
        messages: [
          ...previous.messages,
          ...(result.text ? [{ role: "assistant" as const, text: result.text, ...(artifactId && { artifactId }) }] : []),
          ...(result.notice ? [{ role: "notice" as const, text: result.notice }] : []),
        ],
      }));
    } catch (reason) {
      const partial = running()[id]?.text;
      updateChat(id, (previous) => ({
        ...previous,
        messages: [
          ...previous.messages.filter((message) => persisted || message !== submittedMessage),
          ...(partial ? [{ role: "assistant" as const, text: partial }] : []),
          { role: "notice", text: String(reason) },
        ],
      }));
    } finally {
      if (activeChat() === id && stopButton === document.activeElement) focusComposer();
      setRunning((items) => ({ ...items, [id]: { text: "", phase: "saving" } }));
      const saved = await saveWorkspace(workspace());
      if (saved && website) {
        const stillSelected = () => activeChat() === id && chatSelectionEpoch() === selectedEpoch;
        if (documents.pane() === startingPane && stillSelected()) {
          await documents.autoOpenWebsite(website.result.offer, {
            chatId: id, messageId: website.messageId, fenceOrdinal: website.result.fenceOrdinal,
          }, stillSelected);
        }
      }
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

  function openSettings(event: MouseEvent) {
    if (!storageReady()) return;
    setModelMenu(false);
    settingsTrigger = event.currentTarget instanceof HTMLElement ? event.currentTarget : undefined;
    settings.showModal();
  }

  function restoreSettingsFocus() {
    if (settingsTrigger?.isConnected) settingsTrigger.focus();
    else if (connection()) focusComposer();
    settingsTrigger = undefined;
  }

  return (
    <div class="app-shell" classList={{ "has-document": documents.pane().kind !== "closed", "document-expanded": expandedDocument() && documents.pane().kind !== "closed" }} onDragOver={(event) => {
      if (!event.defaultPrevented) {
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = "none";
      }
    }} onDrop={(event) => event.preventDefault()}>
      <Show when={sidebar()}>
        <aside class="sidebar" aria-label="Workspace navigation">
          <div class="sidebar-top">
            <div class="brand"><span class="brand-mark"><Icon name="terminal" /></span><strong>TNIA</strong></div>
            <button ref={sidebarToggle} class="icon-button" title="Hide sidebar" aria-label="Hide sidebar" onClick={toggleSidebar}><Icon name="sidebar" /></button>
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
        <Show when={chat()} fallback={
          <section class="empty-state">
            <span class="empty-mark"><Icon name={connection() ? "chat" : "terminal"} /></span>
            <div class="empty-copy">
              <h1>{!storageReady() ? storageError() ? "Workspace unavailable" : "Opening your workspace…"
                : !desktop ? "Open TNIA on your desktop"
                : !connection() ? "Connect a provider to start chatting"
                : folder()?.name ?? "What would you like to explore?"}</h1>
              <p>{!storageReady() ? "Your chats and drafts are stored on this device."
                : !desktop ? "TNIA needs the desktop app to reach your local CLI."
                : !connection() ? "Install and sign in to a supported CLI in your terminal, then connect it here. TNIA uses your existing account."
                : folder()
                  ? "New chats you start here are saved in this folder."
                  : "Ask a question, work through a plan, or see an idea as a chart."}</p>
            </div>
            <Show when={connection()} fallback={
              <Show when={desktop && storageReady()}>
                <button type="button" class="primary-button empty-connect" onClick={openSettings}>
                  Connect a provider
                </button>
              </Show>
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
          {(item) => <ChatTranscript chat={item()} response={activeResponse()}
            onOpenRecoveryCopy={(summary, origin, trigger) => documents.open(summary, trigger, origin)}
            onOpenArtifact={(offer, origin, trigger) =>
              documents.openOffer(offer, origin, trigger, () => saveWorkspace(workspace()))} />}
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
          <form class="composer" classList={{ "composer-offline": !connection() }}
            onSubmit={(event) => { event.preventDefault(); void send(); }}>
            <div class="attachment-list" aria-label="Message attachments">
              <For each={attachments()}>{(item) => <div class="attachment-chip">
                <Show when={item.kind === "image"} fallback={<span>{item.name} · Ready · {item.textChars.toLocaleString()} text characters</span>}>
                  <AttachmentImage attachment={item} />
                </Show>
                <For each={item.warnings}>{(warning) => <small>{warning}</small>}</For>
                <button type="button" aria-label={`Remove ${item.name}`} onClick={() => removeAttachment(draftKey(), item.id)}>×</button>
              </div>}</For>
              <For each={jobs()}>{(item) => <div class="attachment-chip" classList={{ "attachment-error": item.kind === "error" }}>
                <span role={item.kind === "error" ? "alert" : "status"}>{item.name} · {item.kind === "pending" ? "Preparing…" : item.message}</span>
                <button type="button" aria-label={`Remove ${item.name}`} onClick={() => removeAttachment(draftKey(), item.id)}>×</button>
              </div>}</For>
            </div>
            <Show when={attachmentLimit()}>{(message) => <p class="attachment-disclosure" role="alert">{message()}</p>}</Show>
            <Show when={omittedEarlierAttachments()}>
              <p class="attachment-disclosure">This is a new agent session. Earlier attachment contents won’t be resent; attach those files again if needed.</p>
            </Show>
            <Show when={hasImages()}>
              <div class="attachment-disclosure">
                <Show when={provider() === "codex" || provider() === "opencode"} fallback={<p role="alert">{imageGate()}</p>}>
                  <label><input type="checkbox" checked={imageConsent()} onChange={(event) => setImageConsent(event.currentTarget.checked)} />
                    Send actual image bytes. This model's vision support is unknown; it may reject images.</label>
                </Show>
              </div>
            </Show>
            <textarea ref={editor} aria-label="Message" disabled={!desktop}
              placeholder={connection() ? "Message…" : "Draft a message…"} rows={2}
              value={draft()} onInput={(event) => updateDraft(event.currentTarget.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey && !event.isComposing && canSend()) {
                  event.preventDefault();
                  void send();
                }
              }} />
            <div class="composer-toolbar">
              <div class="composer-context">
                <Show when={!sidebar()}>
                  <button ref={sidebarToggle} class="icon-button" type="button" aria-label="Show sidebar" title="Show sidebar"
                    onClick={toggleSidebar}><Icon name="sidebar" /></button>
                  <button class="icon-button" type="button" title={newChatLabel()} aria-label={newChatLabel()} disabled={!storageReady()}
                    onClick={() => newChat(activeFolderId())}><Icon name="edit" /></button>
                </Show>
                <button class="icon-button attach-button" type="button" aria-label="Attach" title="Attach files"
                  disabled={!desktop || !storageReady()} onClick={() => attachmentPicker.click()}><Icon name="paperclip" /></button>
                <input ref={attachmentPicker} type="file" hidden multiple aria-label="Attach documents or images"
                  accept=".txt,.md,.docx,.pdf,.png,.jpg,.jpeg" onChange={(event) => {
                    const files = Array.from(event.currentTarget.files ?? []);
                    const key = draftKey();
                    event.currentTarget.value = "";
                    for (const file of files) void attachFile(file, key);
                  }} />
                <Show when={chat()} fallback={
                  <Show when={connection()}>
                    <label class="provider-picker">
                      <Icon name="terminal" />
                      <select aria-label="Chat provider" value={provider() ?? ""} onChange={(event) => {
                        const value = event.currentTarget.value;
                        if (isProvider(value) && connections()[value]) {
                          setSelectedProvider(value);
                          setModelMenu(false);
                        }
                      }}>
                        <For each={connectedProviders()}>{(item) => <option value={item.id}>{item.name}</option>}</For>
                      </select>
                    </label>
                  </Show>
                }>
                  <span class="fixed-provider" title="The provider is fixed for this chat">
                    <Icon name="terminal" />{providerName()}
                  </span>
                </Show>
                <Show when={connection()}>
                  <div class="model-picker" ref={modelPicker}
                    onFocusOut={(event) => {
                      if (event.relatedTarget instanceof Node && !event.currentTarget.contains(event.relatedTarget)) {
                        setModelMenu(false);
                      }
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Escape" && !event.isComposing && modelMenu()) {
                        event.preventDefault();
                        setModelMenu(false);
                        modelTrigger?.focus();
                      }
                    }}>
                    <button ref={modelTrigger} class="model-trigger" type="button" aria-label={`Chat model: ${modelName()}`}
                      aria-expanded={modelMenu()} aria-controls="chat-model-menu" disabled={Boolean(currentRun())}
                      title={modelName()} onClick={() => modelMenu() ? setModelMenu(false) : openModelMenu()}>
                      {modelName()} <Icon name="chevron" />
                    </button>
                    <Show when={modelMenu()}>
                      <div class="model-menu" id="chat-model-menu" style={{ "max-height": `${modelMenuHeight()}px` }} onKeyDown={navigateModels}>
                        <input type="search" aria-label="Search models" placeholder="Search models…" value={modelSearch()}
                          ref={(element) => {
                            modelInput = element;
                            queueMicrotask(() => { if (element.isConnected) element.focus(); });
                          }}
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
                        <div class="model-options" ref={modelOptions} role="group" aria-label="Models">
                          <Show when={!modelSearch().trim()}>
                            <button class="model-option" type="button" aria-pressed={model() === null}
                              onClick={() => chooseModel(null)}>CLI default</button>
                          </Show>
                          <For each={matchingModels()} fallback={<p>No matching models.</p>}>{(option) =>
                            <button class="model-option" type="button" aria-pressed={model() === option.id}
                              onClick={() => chooseModel(option.id)}>
                              <span>{option.name}</span>
                              <Show when={option.name !== option.id}><small title={option.id}>{option.id}</small></Show>
                            </button>
                          }</For>
                        </div>
                      </div>
                    </Show>
                  </div>
                </Show>
                <Show when={folder()}>{(item) => <span class="composer-folder" title={folderPath()}><Icon name={item().icon} /><span>{item().name}</span></span>}</Show>
                <span class="turn-status" role="status">
                  {activeResponse()?.phase === "stopping" ? "Stopping response…"
                    : activeResponse() ? `${providerName()} is responding…` : ""}
                </span>
              </div>
              <Show when={activeResponse()} fallback={<button class="send-button" type="submit" aria-label="Send message" title="Send message" disabled={!canSend()}><Icon name="arrow" /></button>}>
                {(run) => <button ref={stopButton} class="send-button stop-button" type="button" aria-label="Stop response"
                  title="Stop response" aria-disabled={run().phase === "stopping" ? true : undefined} onClick={stop}><Icon name="stop" /></button>}
              </Show>
            </div>
          </form>
          <div class="composer-note">
            <Show when={connection()} fallback={
              <Show when={desktop && storageReady()}>
                <Show when={chat()} fallback="Drafts are saved on this device. Connect to send.">
                  <button type="button" onClick={openSettings}>Reconnect {providerName()} to send</button>
                </Show>
              </Show>
            }>
              <Show when={validModel()} fallback={
                <>This model is unavailable. <button type="button" disabled={Boolean(currentRun())}
                  onClick={openModelMenu}>Choose a model</button></>
              }>Runs through your local CLI</Show>
            </Show>
          </div>
        </div>
      </main>
      <DocumentPane store={documents} preferredWidth={documentWidth()} onWidthChange={setDocumentWidth}
        sidebar={sidebar()} expanded={expandedDocument()} toggleExpanded={() => setExpandedDocument((value) => !value)} />

      <dialog class="modal settings-dialog" ref={settings} aria-labelledby="settings-title" onClose={restoreSettingsFocus}>
        <div class="modal-header">
          <div><h2 id="settings-title">Provider settings</h2><p>Install the CLI and sign in from your terminal before connecting it here.</p></div>
          <button class="icon-button" aria-label="Close settings" onClick={() => settings.close()}><Icon name="close" /></button>
        </div>
        <form onSubmit={(event) => event.preventDefault()}>
          <div class="modal-body">
            <Show when={connectedProviders().length > 1}>
              <label class="field default-provider"><span>Default provider for new chats</span>
                <select value={preferredProvider() ?? ""} onChange={(event) => {
                  const value = event.currentTarget.value;
                  if (isProvider(value)) {
                    batch(() => {
                      setDefaultProvider(value);
                      if (!chat()) setSelectedProvider(value);
                    });
                  }
                }}>
                  <For each={connectedProviders()}>{(item) => <option value={item.id}>{item.name}</option>}</For>
                </select>
              </label>
            </Show>
            <div class="provider-list">
              <For each={availableProviders}>{(item) => {
                const connected = () => connections()[item.id];
                const pending = () => Boolean(connecting()[item.id]);
                const [details, setDetails] = createSignal(false);
                let action!: HTMLButtonElement;
                return (
                  <section class="provider-card" aria-label={item.name}>
                    <div class="provider-heading">
                      <div class="provider-identity">
                        <strong>{item.name}</strong>
                        <span class="provider-status" classList={{ ready: Boolean(connected()) }}>
                          {connected() ? "Connected" : "Not connected"}
                        </span>
                      </div>
                      <div class="provider-tools">
                        <button class="secondary-button provider-details-toggle" type="button"
                          aria-label={`Details for ${item.name}`} aria-expanded={details()} aria-controls={`provider-details-${item.id}`}
                          onClick={() => setDetails(!details())}>Details <Icon name="chevron" /></button>
                        <button class="secondary-button provider-action" ref={action} type="button" disabled={!desktop}
                          aria-disabled={pending() ? true : undefined}
                          aria-label={connected() ? `Refresh ${item.name} models` : `Connect ${item.name}`}
                          onClick={() => void connect(item.id)}>
                          {connected() ? pending() ? "Refreshing…" : "Refresh models" : pending() ? "Connecting…" : "Connect"}
                        </button>
                      </div>
                    </div>
                    <Show when={details()}>
                      <div class="provider-details" id={`provider-details-${item.id}`}>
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
                          <button class="secondary-button provider-disconnect" type="button" disabled={!desktop || pending()}
                            aria-label={`Disconnect ${item.name}`} onClick={() => {
                              action.focus();
                              disconnect(item.id);
                            }}>Disconnect</button>
                        </Show>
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
