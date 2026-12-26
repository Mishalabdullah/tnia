import { batch, createEffect, createMemo, createSignal, For, Match, onCleanup, onMount, Show, Switch } from "solid-js";
import { Channel, invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { decodeWorkspace, emptyWorkspace, folderTrail, isProvider, legacyStorageKey, providers, readLegacyWorkspace, responseStyles } from "./workspace";
import type { Chat, ChatMessage, Connections, Folder, ModelOption, Provider, TurnEvent, TurnResult, Workspace } from "./workspace";
import { accentColor, accentInk, accents, applyAppearance, readLocalAppearance, writeLocalAppearance, type AccentId, type ThemeMode } from "./appearance";
import { buildDesktopTranscript, desktopHistory, readLocalDesktopSettings, writeLocalDesktopSettings, type DesktopAction, type DesktopSettings, type DesktopSnapshot, type DockSide } from "./desktop";
import { matchesShortcut, modLabel, shortcutText } from "./shortcuts";
import ShortcutKeys from "./ShortcutKeys";
import ShortcutGroups from "./ShortcutGroups";
import { createQuakeChatShortcut } from "./QuakeChatShortcut";
import MemorySettings from "./MemorySettings";
import ChatFolders from "./ChatFolders";
import ChatTranscript from "./ChatTranscript";
import { firstHtmlOffer, hasArtifactOffer, omitArtifactBodies } from "./documents/artifactOffer";
import { DocumentPane } from "./documents/DocumentPane";
import { createDocumentStore } from "./documents/store";
import { newId } from "./localId";
import { prepareAttachment, type AttachmentJob, type AttachmentRef } from "./attachments";
import Icon from "./Icon";
import ProviderIcon from "./ProviderIcon";
import AttachmentImage from "./AttachmentImage";
import "./App.css";

const availableProviders = Object.values(providers);
type ActiveResponse = { text: string; phase: "streaming" | "stopping" };
type RunningResponse = ActiveResponse | { text: ""; phase: "saving" };
const settingsCategories = [
  { id: "providers", label: "Providers", icon: "terminal" },
  { id: "appearance", label: "Appearance", icon: "palette" },
  { id: "shortcuts", label: "Shortcuts", icon: "keyboard" },
  { id: "memory", label: "Memory", icon: "book" },
  { id: "responses", label: "Response style", icon: "chat" },
  { id: "desktop", label: "Desktop", icon: "monitor" },
] as const;
type SettingsCategory = typeof settingsCategories[number]["id"];
const themeOptions: { id: ThemeMode; label: string; icon: "monitor" | "sun" | "moon" }[] = [
  { id: "system", label: "System", icon: "monitor" },
  { id: "light", label: "Light", icon: "sun" },
  { id: "dark", label: "Dark", icon: "moon" },
];
const dockSideOptions: { id: DockSide; label: string }[] = [
  { id: "left", label: "Left" },
  { id: "right", label: "Right" },
];
// A resumed CLI may keep its original prompt. Bump this for incompatible prompt changes.
const chatPromptVersion = 12;

function App() {
  const initial = emptyWorkspace;
  const desktop = isTauri();
  const { QuakeChatShortcut, enabled: quakeEnabled } = createQuakeChatShortcut(desktop);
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
  const localAppearance = readLocalAppearance();
  const [accent, setAccent] = createSignal<AccentId>(localAppearance.accent ?? initial.view.accent);
  const [themeMode, setThemeMode] = createSignal<ThemeMode>(localAppearance.theme ?? initial.view.theme);
  const [autoMemory, setAutoMemory] = createSignal(initial.view.autoMemory);
  const [responseStyle, setResponseStyle] = createSignal(initial.view.responseStyle);
  const [desktopSettings, setDesktopSettings] = createSignal<DesktopSettings>(readLocalDesktopSettings());
  const [completion, setCompletion] = createSignal(0);
  const [ack, setAck] = createSignal("");
  const [panelImageError, setPanelImageError] = createSignal("");
  const [memoryRevision, setMemoryRevision] = createSignal(0);
  function refreshMemory() {
    setChats(items => items.map(chat => chat.sessionId ? { ...chat, sessionId: null } : chat));
    setMemoryRevision(value => value + 1);
  }
  const [systemLight, setSystemLight] = createSignal(typeof window !== "undefined"
    && typeof window.matchMedia === "function" && window.matchMedia("(prefers-color-scheme: light)").matches);
  const [settingsCategory, setSettingsCategory] = createSignal<SettingsCategory>("providers");
  const [switcherOpen, setSwitcherOpen] = createSignal(false);
  const [settingsMounted, setSettingsMounted] = createSignal(false);
  const [shortcutsOpen, setShortcutsOpen] = createSignal(false);
  const [switcherQuery, setSwitcherQuery] = createSignal("");
  const [switcherIndex, setSwitcherIndex] = createSignal(0);
  const [newFolderRequest, setNewFolderRequest] = createSignal(0);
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
  let shortcutsDialog!: HTMLDialogElement;
  let shortcutsTrigger: HTMLElement | undefined;
  let switcherDialog!: HTMLDialogElement;
  let switcherInput!: HTMLInputElement;
  let switcherList!: HTMLDivElement;
  let switcherTrigger: HTMLElement | undefined;
  let switcherPicked = false;
  let editor!: HTMLTextAreaElement;
  let composerResizeQueued = false;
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
  const imageProviderError = () => provider() === "antigravity"
    ? "Antigravity is text-only. Remove images or choose another provider."
    : provider() === "claude" ? "Claude image delivery is not locally verified. Choose Codex or OpenCode."
    : "";
  const imageGate = () => hasImages() ? imageProviderError() : "";
  const currentRun = () => running()[chat()?.id ?? ""];
  const activeResponse = () => {
    const run = currentRun();
    return run?.phase === "saving" ? undefined : run;
  };
  const validModel = () => model() === null || connection()?.models.some(({ id }) => id === model());
  const canSend = () => Boolean(desktop && storageReady() && (draft().trim() || attachments().length)
    && !jobs().length && !imageGate() && !attachmentLimit() && !currentRun() && connection() && validModel());
  function sendBlockedReason() {
    if (!desktop) return "Open Wing on your desktop.";
    if (!storageReady()) return storageError() ? "Workspace unavailable." : "Opening workspace…";
    if (!connection()) return "Connect a provider to send.";
    if (!validModel()) return "This model is unavailable.";
    if (currentRun()) return "A response is already running.";
    return "";
  }
  const providerName = () => {
    const id = provider();
    return id ? providers[id].name : "";
  };
  const workspace = createMemo<Workspace>(() => ({
    folders: folders(), chats: chats(), drafts: drafts(), draftAttachments: draftAttachments(), paths: paths(), connections: connections(), defaultProvider: defaultProvider(),
    view: {
      chatId: activeChat(), folderId: activeFolderId(), collapsedFolders: collapsedFolders(), provider: selectedProvider(), sidebar: sidebar(),
      documentWidth: documentWidth(), accent: accent(), theme: themeMode(), autoMemory: autoMemory(),
      responseStyle: responseStyle(),
    },
  }));

  createEffect(() => { applyAppearance(accent(), themeMode(), systemLight()); });
  createEffect(() => { writeLocalAppearance(accent(), themeMode()); });
  createEffect(() => { writeLocalDesktopSettings(desktopSettings()); });
  createEffect(() => {
    activeChat();
    draftFolder();
    draft();
    sidebar();
    documentWidth();
    scheduleComposerResize();
  });

  const runningChatIds = createMemo(() => Object.keys(running()).join("\0"));
  const panelEnabled = () => desktop && (desktopSettings().dock || quakeEnabled());
  const pickerProvider = createMemo(provider);
  const pickerModel = createMemo(model);
  const pickers = createMemo(() => ({
    providers: connectedProviders().map(({ id, name }) => ({ id, name })),
    models: pickerProvider() ? connections()[pickerProvider()!]?.models ?? [] : [],
    model: pickerModel() ?? "",
  }));
  const desktopChats = createMemo(() => {
    if (!panelEnabled()) return [];
    const busy = new Set(runningChatIds().split("\0"));
    return chats().map(({ id, title, folderId, provider }) => ({
      id, title, provider, running: busy.has(id),
      project: folderTrail(indexedFolders(), folderId).map(({ name }) => name).join(" / "),
    }));
  });
  const panelHistory = createMemo(() => {
    if (!panelEnabled()) return [];
    return desktopHistory((chat()?.messages ?? []).map((message) => {
      if (message.role !== "user" || !message.attachments?.length) return message;
      const names = message.attachments.map(({ name }) => name).join(", ");
      return { role: message.role, text: [message.text, `Attached: ${names}`].filter(Boolean).join("\n") };
    }));
  });
  const desktopSnapshot = createMemo<DesktopSnapshot>(() => {
    const settings = desktopSettings();
    const current = chat();
    return {
      dock: settings.dock, dockSide: settings.dockSide, notch: settings.notch, chime: settings.chime,
      active: current?.id ?? "",
      title: current?.title ?? "New chat",
      provider: provider() ?? "",
      chats: desktopChats(),
      pickers: pickers(),
      messages: panelEnabled() ? buildDesktopTranscript(panelHistory(), activeResponse()?.text ?? "") : [],
      running: Object.values(running()).filter(Boolean).length,
      busy: Boolean(current && currentRun()),
      blocked: sendBlockedReason(),
      completion: completion(),
      accent: accentColor(accent()),
      ack: ack(),
      ...(panelImageError() ? { imageError: panelImageError() } : {}),
    };
  });
  let pendingDesktopSnapshot: DesktopSnapshot | undefined;
  let desktopSnapshotScheduled = false;
  let desktopSnapshotInFlight = false;
  let deliveredChats: DesktopSnapshot["chats"] | undefined;
  let deliveredPickers: DesktopSnapshot["pickers"] | undefined;
  function flushDesktopSnapshot() {
    desktopSnapshotScheduled = false;
    if (!desktop || desktopSnapshotInFlight || !pendingDesktopSnapshot) return;
    const { chats, pickers, ...snapshot } = pendingDesktopSnapshot;
    pendingDesktopSnapshot = undefined;
    desktopSnapshotInFlight = true;
    // Send the menu once per change, even when streaming coalesces updates.
    const payload = { ...snapshot, ...(chats !== deliveredChats && { chats }), ...(pickers !== deliveredPickers && { pickers }) };
    void invoke("desktop_snapshot", { snapshot: payload }).then(() => {
      deliveredChats = chats;
      deliveredPickers = pickers;
    }).catch(() => { deliveredChats = undefined; deliveredPickers = undefined; }).finally(() => {
      desktopSnapshotInFlight = false;
      if (pendingDesktopSnapshot && !desktopSnapshotScheduled) {
        desktopSnapshotScheduled = true;
        queueMicrotask(flushDesktopSnapshot);
      }
    });
  }
  function scheduleDesktopSnapshot(snapshot: DesktopSnapshot) {
    if (!desktop) return;
    pendingDesktopSnapshot = snapshot;
    if (desktopSnapshotScheduled || desktopSnapshotInFlight) return;
    desktopSnapshotScheduled = true;
    // A microtask coalesces bursts of state changes and still runs while the main window is hidden.
    queueMicrotask(flushDesktopSnapshot);
  }
  createEffect(() => { scheduleDesktopSnapshot(desktopSnapshot()); });

  createEffect(() => {
    if (desktop && storageReady()) {
      const snapshot = workspace();
      if (lastSaved) void saveWorkspace(snapshot);
      else lastSaved = snapshot;
    }
  });

  const switcherResults = createMemo(() => {
    if (!switcherOpen()) return [];
    const query = switcherQuery().trim().toLowerCase();
    if (!query) return chats();
    return chats().filter((item) => {
      const trail = folderTrail(indexedFolders(), item.folderId).map(({ name }) => name).join(" / ");
      return item.title.toLowerCase().includes(query) || trail.toLowerCase().includes(query)
        || providers[item.provider].name.toLowerCase().includes(query);
    });
  });

  createEffect(() => {
    const length = switcherResults().length;
    if (switcherIndex() >= length) setSwitcherIndex(Math.max(0, length - 1));
  });

  createEffect(() => {
    if (!switcherOpen()) return;
    switcherIndex();
    switcherResults();
    queueMicrotask(() => {
      switcherList?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
    });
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
    const media = window.matchMedia?.("(prefers-color-scheme: light)");
    if (media) {
      const updateSystemTheme = (event: MediaQueryListEvent) => setSystemLight(event.matches);
      media.addEventListener("change", updateSystemTheme);
      onCleanup(() => media.removeEventListener("change", updateSystemTheme));
    }
    const protectUnbackedDraft = (event: BeforeUnloadEvent) => {
      if (documents.hasUnprotectedDraft()) {
        event.preventDefault();
        event.returnValue = true;
      }
    };
    const handleGlobalKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return;
      if (document.querySelector("dialog[open]")) return;
      const target = event.target;
      const editable = target instanceof HTMLElement
        && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName));
      if (matchesShortcut(event, "mod+b")) { event.preventDefault(); toggleSidebar(); return; }
      if (matchesShortcut(event, "mod+k")) { event.preventDefault(); openSwitcher(); return; }
      if (matchesShortcut(event, "mod+n")) {
        if (!storageReady()) return;
        event.preventDefault();
        newChat(activeFolderId());
        return;
      }
      if (matchesShortcut(event, "mod+shift+n")) {
        if (!storageReady()) return;
        event.preventDefault();
        if (!sidebar()) setSidebar(true);
        setNewFolderRequest((value) => value + 1);
        return;
      }
      if (matchesShortcut(event, "mod+,")) {
        if (!storageReady()) return;
        event.preventDefault();
        openSettings();
        return;
      }
      if (matchesShortcut(event, "mod+/")) { event.preventDefault(); openShortcuts(); return; }
      if (matchesShortcut(event, "mod+shift+m")) {
        if (!connection() || currentRun()) return;
        event.preventDefault();
        if (modelMenu()) { setModelMenu(false); modelTrigger?.focus(); }
        else openModelMenu();
        return;
      }
      if (matchesShortcut(event, "mod+shift+u")) {
        if (!desktop || !storageReady()) return;
        event.preventDefault();
        attachmentPicker.click();
        return;
      }
      if (matchesShortcut(event, "mod+.")) {
        if (activeResponse()?.phase !== "streaming") return;
        event.preventDefault();
        void stop();
        return;
      }
      if (matchesShortcut(event, "alt+arrowup") || matchesShortcut(event, "alt+arrowdown")) {
        if (editable) return;
        const list = chats();
        if (!list.length) return;
        event.preventDefault();
        const current = list.findIndex((item) => item.id === activeChat());
        const delta = event.key === "ArrowUp" ? -1 : 1;
        const next = current === -1 ? 0 : (current + delta + list.length) % list.length;
        openChat(list[next]);
        return;
      }
      if (matchesShortcut(event, "?")) {
        if (editable) return;
        event.preventDefault();
        openShortcuts();
        return;
      }
      if (matchesShortcut(event, "/")) {
        if (editable || !connection()) return;
        event.preventDefault();
        focusComposer();
      }
    };
    window.addEventListener("beforeunload", protectUnbackedDraft);
    window.addEventListener("keydown", handleGlobalKeyDown);
    window.addEventListener("resize", resizeComposer);
    let composerWidth = editor.clientWidth;
    const composerObserver = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(() => {
      const width = editor.clientWidth;
      if (width === composerWidth) return;
      composerWidth = width;
      resizeComposer();
    });
    composerObserver?.observe(editor);
    resizeComposer();
    let disposed = false;
    let stopDesktopActions: (() => void) | undefined;
    if (desktop) {
      void listen<DesktopAction>("desktop-action", (event) => {
        if (!disposed) handleDesktopAction(event.payload);
      }).then((unlisten) => {
        if (disposed) void Promise.resolve(unlisten()).catch(() => {});
        else stopDesktopActions = unlisten;
      }).catch(() => {});
    }
    onCleanup(() => {
      disposed = true;
      window.removeEventListener("beforeunload", protectUnbackedDraft);
      window.removeEventListener("keydown", handleGlobalKeyDown);
      window.removeEventListener("resize", resizeComposer);
      composerObserver?.disconnect();
      if (stopDesktopActions) void Promise.resolve(stopDesktopActions()).catch(() => {});
    });
  });

  async function sendPanelImages(active: string, text: string, token: string, images: unknown) {
    const epoch = chatSelectionEpoch();
    const selected = provider();
    const started = performance.now();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 25_000);
    try {
      if (imageProviderError()) throw new Error(imageProviderError());
      if (!Array.isArray(images) || !images.length || images.length > 4) throw new Error("Attach 1–4 images.");
      const references: AttachmentRef[] = [];
      for (const image of images) {
        if (!image || typeof image.name !== "string" || typeof image.base64 !== "string"
          || image.base64.length > 4 * Math.ceil(5 * 1024 * 1024 / 3)
          || !(image.mime === "image/png" && /\.png$/i.test(image.name)
            || image.mime === "image/jpeg" && /\.jpe?g$/i.test(image.name))) {
          throw new Error("Use PNG or JPEG images up to 5 MiB each.");
        }
        const binary = atob(image.base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        const file = new File([bytes], image.name, { type: image.mime });
        const reference = await prepareAttachment(file, controller.signal);
        if (reference.kind !== "image") throw new Error("Wing couldn't store that image.");
        references.push(reference);
      }
      // Never deliver a paste to a different conversation after an async import.
      if (epoch !== chatSelectionEpoch() || active !== (activeChat() ?? "") || selected !== provider()
        || sendBlockedReason() || performance.now() - started >= 25_000) {
        throw new Error("The chat changed or became unavailable. Try sending again.");
      }
      batch(() => {
        setPanelImageError("");
        setAck(token);
        void send({ text, fromPanel: true, images: references });
      });
    } catch (error) {
      batch(() => {
        setPanelImageError(error instanceof Error ? error.message : String(error));
        setAck(token);
      });
    } finally {
      clearTimeout(timeout);
    }
  }

  function handleDesktopAction(payload: unknown) {
    if (!desktop || typeof payload !== "object" || payload === null) return;
    const action = payload as Record<string, unknown>;
    if (action.type === "provider" || action.type === "model") {
      if (!storageReady() || currentRun() || action.active !== (activeChat() ?? "")
        || action.provider !== (provider() ?? "") || typeof action.id !== "string") return;
      const id = action.id;
      if (action.type === "provider") {
        if (!isProvider(id) || !connections()[id] || id === provider()) return;
        batch(() => {
          // CLI sessions belong to their original provider.
          if (chat()) newChat(activeFolderId(), false);
          setSelectedProvider(id);
          setModelMenu(false);
        });
      } else if (!id || connection()?.models.some(option => option.id === id)) {
        chooseModel(id || null, false);
      }
      return;
    }
    if (action.type === "switch") {
      if (!storageReady() || typeof action.id !== "string" || action.id === activeChat()) return;
      const target = chats().find(({ id }) => id === action.id);
      if (target) openChat(target);
      return;
    }
    if (action.type === "send") {
      if (typeof action.active !== "string" || typeof action.text !== "string" || typeof action.token !== "string") return;
      if (action.active !== (activeChat() ?? "")) return;
      if (action.images !== undefined && !(Array.isArray(action.images) && !action.images.length)) {
        void sendPanelImages(action.active, action.text, action.token, action.images);
        return;
      }
      if (sendBlockedReason() || !action.text.trim()) return;
      setPanelImageError("");
      setAck(action.token);
      void send({ text: action.text, fromPanel: true });
      return;
    }
    if (action.type === "stop") {
      if (typeof action.active !== "string" || !action.active) return;
      if (action.active !== (activeChat() ?? "")) return;
      void stop();
      return;
    }
    if (action.type === "new") {
      if (!storageReady()) return;
      newChat(activeFolderId());
    }
  }

  function setDesktopSetting<K extends keyof DesktopSettings>(key: K, value: DesktopSettings[K]) {
    setDesktopSettings((current) => ({ ...current, [key]: value }));
  }

  function focusComposer() {
    editor.focus({ preventScroll: true });
  }

  function resizeComposer() {
    if (!editor?.isConnected) return;
    const styles = getComputedStyle(editor);
    const minHeight = Number.parseFloat(styles.minHeight) || 0;
    const parsedMax = Number.parseFloat(styles.maxHeight);
    const maxHeight = Number.isFinite(parsedMax) ? Math.max(minHeight, parsedMax) : Infinity;
    const border = (Number.parseFloat(styles.borderTopWidth) || 0)
      + (Number.parseFloat(styles.borderBottomWidth) || 0);
    editor.style.height = "auto";
    const height = Math.min(Math.max(editor.scrollHeight + border, minHeight), maxHeight);
    editor.style.height = `${height}px`;
  }

  function scheduleComposerResize() {
    if (composerResizeQueued) return;
    composerResizeQueued = true;
    queueMicrotask(() => {
      composerResizeQueued = false;
      resizeComposer();
    });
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
        setAccent(saved.view.accent);
        setThemeMode(saved.view.theme);
        setAutoMemory(saved.view.autoMemory);
        setResponseStyle(saved.view.responseStyle);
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

  function chooseModel(id: string | null, focus = true) {
    const item = chat();
    const selected = provider();
    const current = connection();
    if (!selected || !current || currentRun()) return;
    if (item) updateChat(item.id, (previous) => ({ ...previous, model: id }));
    else setConnections((previous) => ({ ...previous, [selected]: { ...current, model: id } }));
    setModelMenu(false);
    if (focus) focusComposer();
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

  function newChat(folderId: string | null, focus = true) {
    if (documents.pane().kind !== "closed") documents.close(false);
    batch(() => {
      setActiveChat(null);
      setDraftFolder(folderId);
      revealFolder(folderId);
      setSelectedProvider(preferredProvider());
      setModelMenu(false);
    });
    setError("");
    if (focus && connection()) focusComposer();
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

  function attachFiles(files: FileList | null) {
    if (!desktop || !storageReady() || !files?.length) return;
    const key = draftKey();
    for (const file of Array.from(files)) void attachFile(file, key);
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

  async function send(options?: { text: string; fromPanel?: boolean; images?: AttachmentRef[] }) {
    const selected = provider();
    const fromPanel = options?.fromPanel === true;
    const panelText = options?.text ?? "";
    if (!selected) return;
    if (fromPanel) {
      if (sendBlockedReason() || (!panelText.trim() && !options?.images?.length)) return;
    } else if (!canSend()) return;
    const text = fromPanel ? panelText.trim() : draft().trim();
    const capturedDraft = fromPanel ? "" : draft();
    const capturedKey = fromPanel ? "" : draftKey();
    const capturedAttachments = fromPanel ? options?.images ?? [] : attachments().slice();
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
    const currentMessage = text || "Please review the attached files.";
    const prompt = history.length
      ? `Recent chat history for context (JSON):\n${JSON.stringify(history)}\n\nCurrent user message:\n${currentMessage}`
      : currentMessage;
    const submittedMessage: ChatMessage = { role: "user", text, attachments: capturedAttachments };
    let persisted = false;
    let completed = false;
    batch(() => {
      setError("");
      if (!current && !fromPanel) {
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
      if (!await saveWorkspace(workspace())) throw new Error("The message wasn't sent because Wing couldn't save it to SQLite.");
      persisted = true;
      if (!fromPanel) batch(() => {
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
          sessionId, executable, model: item.model, autoMemory: autoMemory(),
          responseStyle: responseStyle(),
          attachmentIds: capturedAttachments.map((attachment) => attachment.id),
          imageConsent: capturedAttachments.some((attachment) => attachment.kind === "image"),
        },
        events,
      });
      const artifactId = !result.notice && running()[id]?.phase === "streaming"
        && hasArtifactOffer(result.text) ? newId() : undefined;
      if (!result.notice && running()[id]?.phase === "streaming") completed = true;
      const html = artifactId && firstHtmlOffer(result.text);
      if (html && artifactId) website = { result: html, messageId: artifactId };
      updateChat(id, (previous) => ({
        ...previous,
        ...(result.sessionId ? { sessionId: result.sessionId, chatPromptVersion } : {}),
        messages: [
          ...previous.messages,
          ...(result.text ? [{ role: "assistant" as const, text: result.text, ...(artifactId && { artifactId }) }] : []),
          ...(result.notice ? [{ role: "notice" as const, text: result.notice }] : []),
          ...(result.memoryChanged ? [{ role: "notice" as const, text: "Memory updated · Review in Settings → Memory" }] : []),
        ],
      }));
      if (result.memoryChanged) refreshMemory();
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
      batch(() => {
        setRunning(({ [id]: _, ...rest }) => rest);
        if (saved && completed) setCompletion((value) => value + 1);
      });
      if (saved && website) {
        const stillSelected = () => activeChat() === id && chatSelectionEpoch() === selectedEpoch;
        if (documents.pane() === startingPane && stillSelected()) {
          await documents.autoOpenWebsite(website.result.offer, {
            chatId: id, messageId: website.messageId, fenceOrdinal: website.result.fenceOrdinal,
          }, stillSelected);
        }
      }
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

  function openSettings(event?: MouseEvent) {
    if (!storageReady() || document.querySelector("dialog[open]")) return;
    setModelMenu(false);
    const current = document.activeElement;
    settingsTrigger = event?.currentTarget instanceof HTMLElement
      ? event.currentTarget : current instanceof HTMLElement && current !== document.body ? current : undefined;
    setSettingsCategory("providers");
    // Keep expanded provider details and partially edited paths across reopens.
    setSettingsMounted(true);
    settings.showModal();
  }

  function restoreSettingsFocus() {
    if (settings.open) return;
    if (settingsTrigger?.isConnected) settingsTrigger.focus();
    else if (connection()) focusComposer();
    settingsTrigger = undefined;
  }

  function openShortcuts(trigger?: HTMLElement) {
    if (document.querySelector("dialog[open]")) return;
    setModelMenu(false);
    const current = document.activeElement;
    shortcutsTrigger = trigger ?? (current instanceof HTMLElement && current !== document.body ? current : undefined);
    setShortcutsOpen(true);
    shortcutsDialog.showModal();
  }

  function restoreShortcutsFocus() {
    if (shortcutsDialog.open) return;
    setShortcutsOpen(false);
    if (!shortcutsTrigger?.isConnected && connection()) focusComposer();
    else shortcutsTrigger?.focus({ preventScroll: true });
    shortcutsTrigger = undefined;
  }

  function openSwitcher(trigger?: HTMLElement) {
    if (!storageReady() || document.querySelector("dialog[open]")) return;
    setModelMenu(false);
    const current = document.activeElement;
    switcherTrigger = trigger ?? (current instanceof HTMLElement && current !== document.body ? current : undefined);
    switcherPicked = false;
    setSwitcherQuery("");
    setSwitcherIndex(0);
    setSwitcherOpen(true);
    switcherDialog.showModal();
    queueMicrotask(() => { if (switcherInput?.isConnected) switcherInput.focus(); });
  }

  function closeSwitcher() {
    if (switcherDialog.open) switcherDialog.close();
  }

  function restoreSwitcherFocus() {
    if (switcherDialog.open) return;
    setSwitcherOpen(false);
    const picked = switcherPicked;
    switcherPicked = false;
    if (picked) {
      if (connection()) focusComposer();
      else if (switcherTrigger?.isConnected) switcherTrigger.focus();
    } else if (switcherTrigger?.isConnected) {
      switcherTrigger.focus();
    } else if (connection()) {
      focusComposer();
    }
    switcherTrigger = undefined;
  }

  function chooseSwitcher(item: Chat) {
    switcherPicked = true;
    switcherDialog.close();
    openChat(item);
  }

  function moveSwitcher(delta: number) {
    const length = switcherResults().length;
    if (!length) return;
    setSwitcherIndex((index) => (index + delta + length) % length);
  }

  function settingsMeta() {
    const category = settingsCategory();
    if (category === "responses") {
      return { title: "Response style", description: "Applies to your next message in every chat, across all providers. You can ask for a different style in any message." };
    }
    if (category === "memory") {
      return { title: "Memory", description: "Stored on this Mac without sync. Your provider receives core details and any search matches." };
    }
    if (category === "appearance") {
      return { title: "Appearance settings", description: "Pick an accent color and theme. Changes apply instantly and are saved with your workspace." };
    }
    if (category === "shortcuts") {
      return { title: "Keyboard shortcuts", description: "Work without leaving the keyboard. Press ? outside a text box to open this guide anywhere." };
    }
    if (category === "desktop") {
      return { title: "Desktop", description: "Choose how Wing appears around your Mac desktop. These preferences are saved on this device." };
    }
    return { title: "Provider settings", description: "Connect the local CLIs you already use. Sign-ins stay with each tool." };
  }

  function selectSettingsCategory(category: SettingsCategory, focus = false) {
    setSettingsCategory(category);
    if (focus) queueMicrotask(() => {
      settings?.querySelector<HTMLButtonElement>(`#settings-tab-${category}`)?.focus();
    });
  }

  function navigateSettingsTabs(event: KeyboardEvent) {
    const index = settingsCategories.findIndex((item) => item.id === settingsCategory());
    let next: number | undefined;
    if (event.key === "ArrowDown" || event.key === "ArrowRight") next = (index + 1) % settingsCategories.length;
    else if (event.key === "ArrowUp" || event.key === "ArrowLeft") next = (index - 1 + settingsCategories.length) % settingsCategories.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = settingsCategories.length - 1;
    if (next === undefined) return;
    event.preventDefault();
    selectSettingsCategory(settingsCategories[next].id, true);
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
            <div class="brand"><img class="brand-mark" src="/wing.svg" alt="" /><strong>Wing</strong></div>
            <button ref={sidebarToggle} class="icon-button sidebar-toggle" type="button" title={`Hide sidebar (${modLabel}+B)`}
              aria-label="Hide sidebar" onClick={toggleSidebar}><Icon name="sidebar" /></button>
          </div>
          <div class="sidebar-actions">
            <button class="sidebar-action primary" type="button" title={newChatLabel()} disabled={!storageReady()}
              onClick={() => newChat(activeFolderId())}><Icon name="edit" /><span class="action-label">{newChatLabel()}</span><ShortcutKeys keys="mod+n" /></button>
            <button class="sidebar-action" type="button" title="Search chats" disabled={!storageReady()}
              onClick={(event) => openSwitcher(event.currentTarget)}><Icon name="search" /><span class="action-label">Search chats</span><ShortcutKeys keys="mod+k" /></button>
          </div>
          <nav class="sidebar-scroll">
            <ChatFolders folders={folders()} chats={chats()} selectedFolder={activeFolderId()} selectedChat={activeChat()}
              collapsed={collapsedFolders()} ready={storageReady()} newFolderRequest={newFolderRequest()} onToggle={toggleFolder} onNewChat={newChat}
              onOpenChat={openChat} onCreate={createFolder} onRename={renameFolder} onDelete={deleteFolder} onMoveChat={moveChat} />
          </nav>
          <div class="sidebar-footer">
            <button class="sidebar-action subtle" type="button" title={`Shortcut guide (${modLabel}+/)`}
              onClick={(event) => openShortcuts(event.currentTarget)}><Icon name="keyboard" /><span class="action-label">Shortcut guide</span><ShortcutKeys keys="mod+/" /></button>
            <button class="sidebar-action subtle" type="button" title={`Settings (${modLabel}+,)`} disabled={!storageReady()}
              onClick={openSettings}><Icon name="settings" /><span class="action-label">Settings</span><ShortcutKeys keys="mod+," /></button>
          </div>
        </aside>
      </Show>

      <main class="workspace" classList={{ "has-chat": Boolean(chat()) }}>
        <header class="workspace-header">
          <Show when={!sidebar()}>
            <button ref={sidebarToggle} class="icon-button header-toggle" type="button" aria-label="Show sidebar"
              title={`Show sidebar (${modLabel}+B)`} onClick={toggleSidebar}><Icon name="sidebar" /></button>
          </Show>
          <Show when={connection()} fallback={
            <span class="provider-pill is-muted"><Icon name="terminal" /><span>Not connected</span></span>
          }>
            <Show when={chat()} fallback={
              <label class="provider-pill" title="Choose a provider for this chat">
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
            }>
              <span class="provider-pill is-fixed" title="The provider is fixed for this chat">
                <Icon name="terminal" /><span>{providerName()}</span>
              </span>
            </Show>
          </Show>
          <div class="workspace-header-actions">
            <button class="icon-button" type="button" aria-label="Keyboard shortcuts" title={`Keyboard shortcuts (${modLabel}+/)`}
              onClick={(event) => openShortcuts(event.currentTarget)}><Icon name="keyboard" /></button>
            <Show when={!sidebar()}>
              <button class="icon-button" type="button" aria-label="Settings" title={`Settings (${modLabel}+,)`} disabled={!storageReady()}
                onClick={openSettings}><Icon name="settings" /></button>
            </Show>
          </div>
        </header>

        <Show when={chat()} fallback={
          <section class="empty-state" classList={{ "empty-first-run": !connection() || !storageReady() || !desktop }}>
            <div class="empty-copy">
              <h1>{!storageReady() ? storageError() ? "Workspace unavailable" : "Opening your workspace…"
                : !desktop ? "Open Wing on your desktop"
                : !connection() ? "Connect a provider to start chatting"
                : "How can I help you today?"}</h1>
              <Show when={!connection() || !storageReady() || !desktop}>
                <p>{!storageReady() ? "Your chats and drafts are stored on this device."
                  : !desktop ? "Wing needs the desktop app to reach your local CLI."
                  : "Sign in to a CLI in your terminal, then connect it here."}</p>
              </Show>
            </div>
            <Show when={desktop && storageReady() && !connection()}>
              <button type="button" class="primary-button empty-connect" onClick={openSettings}>
                Connect a provider
              </button>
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
            <Show when={imageGate()}>{(message) => <p class="attachment-disclosure" role="alert">{message()}</p>}</Show>
            <textarea ref={editor} aria-label="Message" disabled={!desktop}
              placeholder={connection() ? "Ask me anything…" : "Draft a message…"} rows={1}
              value={draft()} onInput={(event) => { updateDraft(event.currentTarget.value); resizeComposer(); }}
              onPaste={(event) => {
                const files = event.clipboardData?.files;
                if (files?.length) {
                  event.preventDefault();
                  attachFiles(files);
                  return;
                }
                setTimeout(resizeComposer, 0);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey && !event.isComposing && canSend()) {
                  event.preventDefault();
                  void send();
                }
              }} />
            <div class="composer-toolbar">
              <div class="composer-context">
                <button class="icon-button attach-button" type="button" aria-label="Attach" title={`Attach files (${shortcutText("mod+shift+u")})`}
                  disabled={!desktop || !storageReady()} onClick={() => attachmentPicker.click()}><Icon name="paperclip" /></button>
                <input ref={attachmentPicker} type="file" hidden multiple aria-label="Attach documents or images"
                  accept=".txt,.md,.docx,.pdf,.png,.jpg,.jpeg" onChange={(event) => {
                    attachFiles(event.currentTarget.files);
                    event.currentTarget.value = "";
                  }} />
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
                      title={`${modelName()} · ${shortcutText("mod+shift+m")}`} onClick={() => modelMenu() ? setModelMenu(false) : openModelMenu()}>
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
              <Show when={activeResponse()} fallback={<button class="send-button" type="submit" aria-label="Send message" title="Send message (Enter)" disabled={!canSend()}><Icon name="arrow" /></button>}>
                {(run) => <button ref={stopButton} class="send-button stop-button" type="button" aria-label="Stop response"
                  title={`Stop response (${modLabel}+.)`} aria-disabled={run().phase === "stopping" ? true : undefined} onClick={stop}><Icon name="stop" /></button>}
              </Show>
            </div>
          </form>
          <Show when={connection() ? !validModel() : desktop && storageReady()}>
            <div class="composer-note">
              <Show when={connection()} fallback={
                <Show when={chat()} fallback="Drafts are saved on this device. Connect to send.">
                  <button type="button" onClick={openSettings}>Reconnect {providerName()} to send</button>
                </Show>
              }>
                This model is unavailable. <button type="button" disabled={Boolean(currentRun())}
                  onClick={openModelMenu}>Choose a model</button>
              </Show>
            </div>
          </Show>
        </div>
      </main>
      <DocumentPane store={documents} preferredWidth={documentWidth()} onWidthChange={setDocumentWidth}
        sidebar={sidebar()} expanded={expandedDocument()} toggleExpanded={() => setExpandedDocument((value) => !value)} />

      <dialog class="modal settings-dialog" ref={settings} aria-labelledby="settings-title" onClose={restoreSettingsFocus}>
        <Show when={settingsMounted()}>
        <div class="settings-layout">
          <aside class="settings-side">
            <div class="settings-brand">
              <img class="brand-mark" src="/wing.svg" alt="" />
              <div><strong>Settings</strong><small>Wing</small></div>
            </div>
            <div class="settings-tabs" role="tablist" aria-label="Settings categories" onKeyDown={navigateSettingsTabs}>
              <For each={settingsCategories}>{(item) =>
                <button type="button" role="tab" class="settings-tab" id={`settings-tab-${item.id}`}
                  aria-selected={settingsCategory() === item.id} aria-controls={`settings-panel-${item.id}`}
                  tabIndex={settingsCategory() === item.id ? 0 : -1}
                  onClick={() => selectSettingsCategory(item.id)}><Icon name={item.icon} /><span>{item.label}</span></button>
              }</For>
            </div>
            <p class="settings-nav-note">Connections and appearance are saved on this device.</p>
          </aside>
          <form class="settings-main" onSubmit={(event) => event.preventDefault()}>
            <div class="modal-header">
              <div><h2 id="settings-title">{settingsMeta().title}</h2><p>{settingsMeta().description}</p></div>
              <button class="icon-button" type="button" aria-label="Close settings" onClick={() => settings.close()}><Icon name="close" /></button>
            </div>
            <div class="modal-body settings-body" role="tabpanel" id={`settings-panel-${settingsCategory()}`}
              aria-labelledby={`settings-tab-${settingsCategory()}`}>
              <Switch>
                <Match when={settingsCategory() === "providers"}>
                  <div class="settings-group providers-group">
                    <div class="providers-heading">
                      <h3>Available CLIs</h3>
                      <span class="providers-count">{connectedProviders().length} of {availableProviders.length} connected</span>
                    </div>
                    <Show when={connectedProviders().length > 1}>
                      <label class="field default-provider"><span>Default for new chats</span>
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
                          <section class="provider-card" aria-label={item.name}
                            classList={{ "is-expanded": details(), "is-connected": Boolean(connected()), "has-error": Boolean(connectionErrors()[item.id]) }}>
                            <div class="provider-heading">
                              <span class="provider-icon" classList={{ [`is-${item.id}`]: true }}>
                                <ProviderIcon provider={item.id} />
                              </span>
                              <div class="provider-identity">
                                <div class="provider-name-row">
                                  <strong>{item.name}</strong>
                                  <span class="provider-status" classList={{ ready: Boolean(connected()) && !pending(), pending: pending() }}>
                                    {pending() ? connected() ? "Refreshing…" : "Connecting…" : connected() ? "Connected" : "Not connected"}
                                  </span>
                                </div>
                                <span class="provider-meta">
                                  {pending()
                                    ? connected() ? "Refreshing available models…" : "Checking the CLI and available models…"
                                    : connected()
                                      ? `${connected()?.models.length === 1 ? "1 model" : `${connected()?.models.length} models`} available · ${item.binary}`
                                      : "Sign in from your terminal, then connect"}
                                </span>
                              </div>
                              <div class="provider-tools">
                                <button class="secondary-button provider-details-toggle" type="button"
                                  aria-label={`Details for ${item.name}`} aria-expanded={details()} aria-controls={`provider-details-${item.id}`}
                                  onClick={() => setDetails(!details())}>Details <Icon name="chevron" /></button>
                                <button class="secondary-button provider-action" classList={{ "is-connect": !connected() }} ref={action} type="button" disabled={!desktop}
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
                                <div class="provider-details-grid">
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
                </Match>
                <Match when={settingsCategory() === "responses"}>
                  <div class="response-styles" role="radiogroup" aria-label="Response style">
                    <For each={responseStyles}>{style =>
                      <label classList={{ selected: responseStyle() === style.id }}>
                        <span>{style.label}<small>{style.description}</small></span>
                        <input type="radio" name="response-style" aria-label={style.label}
                          checked={responseStyle() === style.id} onChange={() => setResponseStyle(style.id)} />
                      </label>
                    }</For>
                  </div>
                </Match>
                <Match when={settingsCategory() === "memory"}>
                  <MemorySettings automatic={autoMemory()} onToggle={setAutoMemory}
                    revision={memoryRevision()} onChanged={refreshMemory} />
                </Match>
                <Match when={settingsCategory() === "appearance"}>
                  <div class="settings-group">
                    <div class="settings-group-heading">
                      <h3>Accent color</h3>
                      <p>Used for highlights, focus rings, and primary actions across Wing.</p>
                    </div>
                    <div class="accent-grid" role="group" aria-label="Accent color">
                      <For each={accents}>{(item) =>
                        <button type="button" class="accent-swatch" aria-pressed={accent() === item.id}
                          onClick={() => setAccent(item.id)}>
                          <span class="accent-dot" style={{ background: item.color, color: accentInk(item.color) }}>
                            <Show when={accent() === item.id}><Icon name="check" /></Show>
                          </span>
                          <span>{item.name}</span>
                        </button>
                      }</For>
                    </div>
                  </div>
                  <div class="settings-group">
                    <div class="settings-group-heading">
                      <h3>Theme</h3>
                      <p>System follows your device’s light or dark appearance.</p>
                    </div>
                    <div class="theme-options" role="group" aria-label="Theme">
                      <For each={themeOptions}>{(item) =>
                        <button type="button" class="theme-option" aria-pressed={themeMode() === item.id}
                          onClick={() => setThemeMode(item.id)}><Icon name={item.icon} /><span>{item.label}</span></button>
                      }</For>
                    </div>
                  </div>
                  <div class="settings-group">
                    <div class="settings-group-heading"><h3>Preview</h3></div>
                    <div class="appearance-preview" aria-hidden="true">
                      <span class="preview-dot"><Icon name="arrow" /></span>
                      <span class="preview-pill">Highlight</span>
                      <span class="preview-text">Accent text</span>
                      <span class="preview-button">Primary action</span>
                    </div>
                  </div>
                </Match>
                <Match when={settingsCategory() === "shortcuts"}>
                  <QuakeChatShortcut />
                  <div class="settings-group">
                    <div class="settings-group-heading">
                      <h3>All shortcuts</h3>
                      <p>Press ? outside a text box to open this list anywhere in Wing.</p>
                    </div>
                    <ShortcutGroups />
                  </div>
                </Match>
                <Match when={settingsCategory() === "desktop"}>
                  <QuakeChatShortcut />
                  <div class="settings-group">
                    <div class="settings-group-heading">
                      <h3>Desktop presence</h3>
                      <p>Keep Wing within reach without switching away from your current app.</p>
                    </div>
                    <div class="desktop-toggle-list">
                      <label class="desktop-toggle">
                        <span class="desktop-toggle-copy">
                          <strong>Edge chat</strong>
                          <small>Hover over or click the Wing icon on the {desktopSettings().dockSide} edge to chat over other apps.</small>
                        </span>
                        <input class="desktop-switch" type="checkbox" role="switch" aria-label="Edge chat"
                          checked={desktopSettings().dock}
                          onChange={(event) => setDesktopSetting("dock", event.currentTarget.checked)} />
                      </label>
                      <label class="desktop-toggle">
                        <span class="desktop-toggle-copy">
                          <strong>Notch status</strong>
                          <small>Show live chat activity and status in the MacBook notch area.</small>
                        </span>
                        <input class="desktop-switch" type="checkbox" role="switch" aria-label="Notch status"
                          checked={desktopSettings().notch}
                          onChange={(event) => setDesktopSetting("notch", event.currentTarget.checked)} />
                      </label>
                    </div>
                  </div>
                  <div class="settings-group">
                    <div class="settings-group-heading">
                      <h3>Edge chat side</h3>
                      <p>Choose a screen edge, then drag the Wing icon up or down to adjust its height.</p>
                    </div>
                    <div class="theme-options edge-side-options" role="group" aria-label="Edge chat side">
                      <For each={dockSideOptions}>{(item) =>
                        <button type="button" class="theme-option" aria-pressed={desktopSettings().dockSide === item.id}
                          onClick={() => setDesktopSetting("dockSide", item.id)}><span>{item.label}</span></button>
                      }</For>
                    </div>
                  </div>
                  <div class="settings-group">
                    <div class="settings-group-heading">
                      <h3>Sound</h3>
                      <p>Know when a reply is ready while you are working elsewhere.</p>
                    </div>
                    <div class="desktop-toggle-list">
                      <label class="desktop-toggle">
                        <span class="desktop-toggle-copy">
                          <strong>Completion chime</strong>
                          <small>Play a soft chime when a response finishes and is saved.</small>
                        </span>
                        <input class="desktop-switch" type="checkbox" role="switch" aria-label="Completion chime"
                          checked={desktopSettings().chime}
                          onChange={(event) => setDesktopSetting("chime", event.currentTarget.checked)} />
                      </label>
                    </div>
                  </div>
                </Match>
              </Switch>
            </div>
            <div class="modal-footer">
              <span class="settings-footer-note">{settingsCategory() === "memory" ? "Stored locally · No sync" : settingsCategory() === "desktop" ? "Stored on this device" : "Changes save automatically"}</span>
              <button class="primary-button" type="button" onClick={() => settings.close()}>Done</button>
            </div>
          </form>
        </div>
        </Show>
      </dialog>

      <dialog class="modal shortcuts-dialog" ref={shortcutsDialog} aria-labelledby="shortcuts-title" onClose={restoreShortcutsFocus}>
        <Show when={shortcutsOpen()}>
        <div class="modal-header">
          <div>
            <h2 id="shortcuts-title">Keyboard shortcuts</h2>
            <p>Press {modLabel} for the shortcuts below. Press ? outside a text box to reopen this guide.</p>
          </div>
          <button class="icon-button" type="button" aria-label="Close keyboard shortcuts" onClick={() => shortcutsDialog.close()}><Icon name="close" /></button>
        </div>
        <div class="modal-body"><ShortcutGroups /></div>
        <div class="modal-footer">
          <span class="shortcut-footer-hint">In menus, use ↑ and ↓ to move, Enter to choose, and Esc to close.</span>
          <button class="primary-button" type="button" onClick={() => shortcutsDialog.close()}>Done</button>
        </div>
        </Show>
      </dialog>

      <dialog class="modal switcher-dialog" ref={switcherDialog} aria-label="Search chats" onClose={restoreSwitcherFocus}>
        <div class="switcher-search">
          <Icon name="search" />
          <input ref={switcherInput} type="text" role="combobox" aria-label="Search chats" aria-expanded="true"
            aria-controls="switcher-results" aria-autocomplete="list"
            aria-activedescendant={switcherResults()[switcherIndex()] ? `switcher-option-${switcherResults()[switcherIndex()].id}` : undefined}
            placeholder="Search chats by title, project, or provider…" autocomplete="off" spellcheck={false} value={switcherQuery()}
            onInput={(event) => { setSwitcherQuery(event.currentTarget.value); setSwitcherIndex(0); }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") { event.preventDefault(); moveSwitcher(1); }
              else if (event.key === "ArrowUp") { event.preventDefault(); moveSwitcher(-1); }
              else if (event.key === "Home") { event.preventDefault(); setSwitcherIndex(0); }
              else if (event.key === "End") { event.preventDefault(); setSwitcherIndex(Math.max(0, switcherResults().length - 1)); }
              else if (event.key === "Enter" && !event.isComposing) {
                event.preventDefault();
                const item = switcherResults()[switcherIndex()];
                if (item) chooseSwitcher(item);
              } else if (event.key === "Escape") {
                event.preventDefault();
                closeSwitcher();
              }
            }} />
          <button class="icon-button switcher-close" type="button" aria-label="Close chat search" onClick={closeSwitcher}><Icon name="close" /></button>
        </div>
        <div class="switcher-results" id="switcher-results" role="listbox" aria-label="Chats" ref={switcherList}>
          <For each={switcherResults()} fallback={
            <p class="switcher-empty">{chats().length ? "No chats match your search." : "No chats yet. Start a new chat and it will appear here."}</p>
          }>
            {(item, index) => {
              const trail = () => folderTrail(indexedFolders(), item.folderId).map(({ name }) => name).join(" / ");
              return (
                <button type="button" class="switcher-option" id={`switcher-option-${item.id}`} role="option"
                  aria-selected={index() === switcherIndex()} tabIndex={-1} onClick={() => chooseSwitcher(item)}>
                  <span class="switcher-option-icon"><Icon name="chat" /></span>
                  <span class="switcher-option-body">
                    <strong>{item.title}</strong>
                    <small>{trail() || "Chats"} · {providers[item.provider].name}</small>
                  </span>
                  <Show when={item.id === activeChat()}><span class="switcher-current">Current</span></Show>
                </button>
              );
            }}
          </For>
        </div>
        <div class="switcher-footer" aria-hidden="true">
          <span><kbd>↑</kbd><kbd>↓</kbd> Navigate</span>
          <span><kbd>Enter</kbd> Open</span>
          <span><kbd>Esc</kbd> Close</span>
        </div>
      </dialog>
    </div>
  );
}

export default App;
