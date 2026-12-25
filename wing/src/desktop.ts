import { edgeReply } from "./A2uiMessage";

export type DockSide = "left" | "right";

export type DesktopSettings = {
  dock: boolean;
  dockSide: DockSide;
  notch: boolean;
  chime: boolean;
};

export const defaultDesktopSettings: DesktopSettings = { dock: true, dockSide: "right", notch: true, chime: true };

const desktopSettingsKey = "tnia.desktop.v1";

export function readLocalDesktopSettings(): DesktopSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(desktopSettingsKey) ?? "null") as Record<string, unknown> | null;
    return {
      dock: typeof saved?.dock === "boolean" ? saved.dock : true,
      dockSide: saved?.dockSide === "left" || saved?.dockSide === "right" ? saved.dockSide : "right",
      notch: typeof saved?.notch === "boolean" ? saved.notch : true,
      chime: typeof saved?.chime === "boolean" ? saved.chime : true,
    };
  } catch {
    return { ...defaultDesktopSettings };
  }
}

export function writeLocalDesktopSettings(settings: DesktopSettings) {
  try {
    localStorage.setItem(desktopSettingsKey, JSON.stringify({
      dock: settings.dock, dockSide: settings.dockSide, notch: settings.notch, chime: settings.chime,
    }));
  } catch {
    // The in-memory settings still apply for this session.
  }
}

export type DesktopMessage = { role: string; text: string };
export type DesktopChat = {
  id: string;
  title: string;
  project: string;
  provider: string;
  running: boolean;
};

export type DesktopSnapshot = {
  dock: boolean;
  dockSide: DockSide;
  notch: boolean;
  chime: boolean;
  active: string;
  title: string;
  provider: string;
  messages: DesktopMessage[];
  chats: DesktopChat[];
  running: number;
  busy: boolean;
  blocked: string;
  completion: number;
  accent: string;
  ack: string;
};

export type DesktopAction =
  | { type: "send"; active: string; text: string; token: string }
  | { type: "stop"; active: string }
  | { type: "switch"; id: string }
  | { type: "new" }
  | { type: "open" };

export const maxDesktopMessages = 24;
export const maxDesktopMessageChars = 4000;
export const maxDesktopTranscriptChars = 24000;

function clip(text: string, limit: number) {
  if (text.length <= limit) return text;
  const head = Math.ceil((limit - 1) / 2);
  const tail = limit - 1 - head;
  // An unpaired surrogate would invalidate the entire native JSON update.
  return `${text.slice(0, head).replace(/[\uD800-\uDBFF]$/, "")}…${text.slice(-tail).replace(/^[\uDC00-\uDFFF]/, "")}`;
}

export function desktopHistory(messages: readonly DesktopMessage[]): DesktopMessage[] {
  return messages.slice(-maxDesktopMessages).map(({ role, text }) => ({
    role, text: clip(role === "assistant" ? edgeReply(text, false) : text, maxDesktopMessageChars),
  }));
}

/** Keep the snapshot payload small enough for the native panel's IPC. */
export function buildDesktopTranscript(messages: readonly DesktopMessage[], liveText: string): DesktopMessage[] {
  const bounded = messages.slice();
  const live = edgeReply(liveText.trim(), true);
  if (live) {
    const last = bounded[bounded.length - 1];
    const alreadySaved = last?.role === "assistant" && (last.text.endsWith(live) || last.text === clip(live, maxDesktopMessageChars));
    if (!alreadySaved) bounded.push({ role: "assistant", text: clip(live, maxDesktopMessageChars) });
  }
  const recent = bounded.slice(-maxDesktopMessages);
  let total = recent.reduce((sum, message) => sum + message.text.length, 0);
  while (recent.length > 1 && total > maxDesktopTranscriptChars) {
    total -= recent.shift()!.text.length;
  }
  return recent;
}
