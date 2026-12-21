import { isLocalId } from "./localId";
import { isAccentId, isThemeMode, type AccentId, type ThemeMode } from "./appearance";
import { isAttachmentRef, type AttachmentRef } from "./attachments";
import { decodeSummary, type DocumentSummary } from "./documents/types";

export const providers = {
  codex: { id: "codex", name: "Codex", binary: "codex", description: "Uses your existing OpenAI Codex CLI sign-in." },
  claude: { id: "claude", name: "Claude Code", binary: "claude", description: "Uses your existing Anthropic Claude Code sign-in." },
  antigravity: { id: "antigravity", name: "Antigravity", binary: "agy", description: "Uses your existing Google Antigravity CLI sign-in." },
  opencode: { id: "opencode", name: "OpenCode", binary: "opencode", description: "Uses your existing OpenCode sign-in. Custom models defined in OpenCode configuration do not appear here." },
} as const;

export type Provider = keyof typeof providers;
export const folderIcons = {
  folder: "Folder",
  code: "Code",
  book: "Book",
  briefcase: "Briefcase",
  heart: "Heart",
  globe: "Globe",
  spark: "Spark",
  check: "Checklist",
} as const;

export type FolderIcon = keyof typeof folderIcons;
export type Folder = { id: string; name: string; parentId: string | null; icon: FolderIcon };
export type ChatMessage =
  | { role: "assistant"; text: string; artifactId?: string; recoveryCopies?: DocumentSummary[] }
  | { role: "user"; text: string; attachments?: AttachmentRef[] }
  | { role: "notice"; text: string };

export type Chat = {
  id: string;
  title: string;
  folderId: string | null;
  workingDirectory: string | null;
  provider: Provider;
  model: string | null;
  sessionId: string | null;
  chatPromptVersion?: number;
  messages: ChatMessage[];
};
export type ModelOption = { id: string; name: string };
export type Connection = { models: ModelOption[]; model: string | null };
export type Connections = Partial<Record<Provider, Connection>>;
export type TurnEvent = { kind: "session"; id: string } | { kind: "text"; text: string };
export type TurnResult = { sessionId: string | null; text: string; notice: string | null; memoryChanged: boolean };
export const responseStyles = [
  { id: "default", label: "Default", description: "Adapt the tone and detail to the question." },
  { id: "formal", label: "Formal", description: "Use professional language and a measured tone." },
  { id: "casual", label: "Casual", description: "Keep it relaxed and conversational." },
  { id: "concise", label: "Concise", description: "Get to the point and keep explanations short." },
  { id: "elaborate", label: "Elaborate", description: "Explain in depth with context and examples." },
] as const;
export type Workspace = {
  folders: Folder[];
  chats: Chat[];
  paths: Partial<Record<Provider, string>>;
  connections: Connections;
  defaultProvider: Provider | null;
  drafts: Record<string, string>;
  draftAttachments?: Record<string, AttachmentRef[]>;
  view: {
    chatId: string | null; folderId: string | null; collapsedFolders: string[]; provider: Provider | null;
    sidebar: boolean; documentWidth?: number; accent: AccentId; theme: ThemeMode; autoMemory: boolean;
    responseStyle: typeof responseStyles[number]["id"];
  };
};

export const legacyStorageKey = "tnia.workspace.v1";
export const emptyWorkspace: Workspace = {
  folders: [], chats: [], paths: {}, connections: {}, defaultProvider: null, drafts: {},
  view: { chatId: null, folderId: null, collapsedFolders: [], provider: null, sidebar: true, accent: "blue", theme: "system", autoMemory: true, responseStyle: "default" },
};

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isProvider(value: unknown): value is Provider {
  return value === "codex" || value === "claude" || value === "antigravity" || value === "opencode";
}

type LegacyProject = { id: string; name: string; path: string };

function isLegacyProject(value: unknown): value is LegacyProject {
  return object(value) && typeof value.id === "string" && typeof value.name === "string" && typeof value.path === "string";
}

export function isFolderIcon(value: unknown): value is FolderIcon {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(folderIcons, value);
}

function isFolder(value: unknown): value is Folder {
  return object(value) && typeof value.id === "string" && typeof value.name === "string"
    && (value.parentId === null || typeof value.parentId === "string") && isFolderIcon(value.icon);
}

type StoredChat = Omit<Chat, "folderId" | "workingDirectory" | "model" | "messages"> & {
  folderId?: string | null; projectId?: string | null; workingDirectory?: string | null; model?: string | null;
  messages: { role: ChatMessage["role"]; text: string; artifactId?: unknown; attachments?: unknown; recoveryCopies?: unknown }[];
};

function isChat(value: unknown): value is StoredChat {
  return object(value) && typeof value.id === "string" && typeof value.title === "string"
    && (value.folderId == null || typeof value.folderId === "string")
    && (value.projectId == null || typeof value.projectId === "string")
    && (value.workingDirectory == null || typeof value.workingDirectory === "string")
    && (value.sessionId === null || typeof value.sessionId === "string") && isProvider(value.provider)
    && (value.chatPromptVersion === undefined || (
      typeof value.chatPromptVersion === "number" && Number.isSafeInteger(value.chatPromptVersion)
    ))
    && (value.model == null || typeof value.model === "string")
    && Array.isArray(value.messages) && value.messages.every((message: unknown) =>
      object(message) && (message.role === "user" || message.role === "assistant" || message.role === "notice")
      && typeof message.text === "string");
}

export function folderTrail(folders: ReadonlyMap<string, Folder>, id: string | null): Folder[] {
  const trail: Folder[] = [];
  const visited = new Set<string>();
  let folder = id === null ? undefined : folders.get(id);
  while (folder && !visited.has(folder.id)) {
    visited.add(folder.id);
    trail.push(folder);
    folder = folder.parentId === null ? undefined : folders.get(folder.parentId);
  }
  return trail.reverse();
}

export function decodeWorkspace(saved: unknown): Workspace {
  if (!object(saved) || !Array.isArray(saved.chats) || !saved.chats.every(isChat)
    || (saved.defaultProvider != null && !isProvider(saved.defaultProvider)) || !object(saved.paths)) {
    throw new Error("The saved workspace has an unrecognized format.");
  }
  const legacy = Array.isArray(saved.projects) ? saved.projects.filter(isLegacyProject) : [];
  const legacyPaths = new Map(legacy.map(({ id, path }) => [id, path]));
  const entries = saved.folders === undefined
    ? legacy.map(({ id, name }): Folder => ({ id, name, parentId: null, icon: "folder" }))
    : saved.folders;
  if (!Array.isArray(entries) || !entries.every(isFolder)) {
    throw new Error("The saved chat projects have an unrecognized format.");
  }
  const indexed = new Map(entries.map((folder) => [folder.id, folder]));
  const folders = [...indexed.values()].map((folder) => {
    if (folder.parentId === null) return folder;
    const trail = folderTrail(indexed, folder.parentId);
    return trail.length && trail[0].parentId === null ? folder : { ...folder, parentId: null };
  });
  const existingFolder = (id: unknown) => typeof id === "string" && indexed.has(id) ? id : null;
  const chats = saved.chats.map(({ folderId, projectId, workingDirectory, model, messages, ...item }): Chat => ({
    ...item,
    messages: messages.map(({ role, text, artifactId, attachments, recoveryCopies }): ChatMessage =>
      role === "assistant" && isLocalId(artifactId) ? {
        role, text, artifactId,
        recoveryCopies: Array.isArray(recoveryCopies) ? recoveryCopies.map(decodeSummary) : [],
      }
        : role === "user" ? { role, text, attachments: Array.isArray(attachments) ? attachments.filter(isAttachmentRef).slice(0, 8) : [] }
        : { role, text }),
    folderId: existingFolder(folderId === undefined ? projectId : folderId),
    workingDirectory: workingDirectory === undefined ? legacyPaths.get(projectId ?? "") ?? null : workingDirectory,
    model: model ?? null,
  }));
  const paths: Workspace["paths"] = {};
  for (const [key, value] of Object.entries(saved.paths)) {
    if (isProvider(key) && typeof value === "string") paths[key] = value;
  }
  const connections: Connections = {};
  if (object(saved.connections)) {
    for (const [key, value] of Object.entries(saved.connections)) {
      if (isProvider(key) && object(value) && Array.isArray(value.models)) {
        const models = value.models.filter(isModel);
        if (models.length) {
          connections[key] = { models, model: typeof value.model === "string" ? value.model : null };
        }
      }
    }
  }
  const drafts = object(saved.drafts) ? Object.fromEntries(
    Object.entries(saved.drafts).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
  ) : {};
  const view = object(saved.view) ? saved.view : {};
  const draftAttachments = object(saved.draftAttachments) ? Object.fromEntries(
    Object.entries(saved.draftAttachments).map(([key, value]) => [key, Array.isArray(value) ? value.filter(isAttachmentRef).slice(0, 8) : []]),
  ) : {};
  const defaultProvider = isProvider(saved.defaultProvider) ? saved.defaultProvider : null;
  const chat = chats.find(({ id }) => id === view.chatId);
  const folderId = chat ? chat.folderId : existingFolder(view.folderId === undefined ? view.projectId : view.folderId);
  const collapsed = Array.isArray(view.collapsedFolders) ? view.collapsedFolders : [];
  return {
    folders, chats,
    paths, drafts, draftAttachments, connections,
    defaultProvider,
    view: {
      chatId: chat?.id ?? null, folderId,
      collapsedFolders: [...new Set(collapsed.filter((id): id is string => existingFolder(id) !== null))],
      provider: isProvider(view.provider) ? view.provider : defaultProvider,
      sidebar: view.sidebar !== false,
      documentWidth: typeof view.documentWidth === "number" && Number.isInteger(view.documentWidth)
        && view.documentWidth >= 320 && view.documentWidth <= 1600 ? view.documentWidth : 480,
      accent: isAccentId(view.accent) ? view.accent : "blue",
      theme: isThemeMode(view.theme) ? view.theme : "system",
      autoMemory: view.autoMemory !== false,
      responseStyle: responseStyles.find(style => style.id === view.responseStyle)?.id ?? "default",
    },
  };
}

function isModel(value: unknown): value is ModelOption {
  return object(value) && typeof value.id === "string" && typeof value.name === "string";
}

export function readLegacyWorkspace(): Workspace | null {
  try {
    const saved = localStorage.getItem(legacyStorageKey);
    return saved === null ? null : decodeWorkspace(JSON.parse(saved));
  } catch {
    // Leave an unreadable legacy value in place.
    return null;
  }
}
