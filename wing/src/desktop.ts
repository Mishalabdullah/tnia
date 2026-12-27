import { edgeReply } from "./A2uiMessage";
import type { panelPalette } from "./appearance";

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
  pickers: { providers: { id: string; name: string }[]; models: { id: string; name: string }[]; model: string };
  chats: DesktopChat[];
  running: number;
  busy: boolean;
  blocked: string;
  completion: number;
  accent: string;
  palette?: ReturnType<typeof panelPalette>;
  ack: string;
  imageError?: string;
};

export type DesktopAction =
  | { type: "send"; active: string; text: string; token: string; images?: { name: string; mime: string; base64: string }[] }
  | { type: "stop"; active: string }
  | { type: "switch"; id: string }
  | { type: "provider" | "model"; active: string; provider: string; id: string }
  | { type: "new" }
  | { type: "open" };

export const maxDesktopMessages = 24;
export const maxDesktopMessageChars = 4000;
// One complete widget may need the full 32,768-character surface body plus
// regular Markdown around it. Other messages stay at the smaller limit.
export const maxDesktopWidgetMessageChars = maxDesktopMessageChars + 32_768 + 128;
export const maxDesktopTranscriptChars = 24000;

function clip(text: string, limit: number) {
  if (text.length <= limit) return text;
  const head = Math.ceil((limit - 1) / 2);
  const tail = limit - 1 - head;
  // An unpaired surrogate would invalidate the entire native JSON update.
  return `${text.slice(0, head).replace(/[\uD800-\uDBFF]$/, "")}…${text.slice(-tail).replace(/^[\uDC00-\uDFFF]/, "")}`;
}

export function desktopHistory(messages: readonly DesktopMessage[]): DesktopMessage[] {
  return messages.slice(-maxDesktopMessages).map(({ role, text }) => {
    if (role !== "assistant") return { role, text: clip(text, maxDesktopMessageChars) };
    const snapshot = edgeReply(text, false, maxDesktopWidgetMessageChars);
    const limit = snapshot.widget ? maxDesktopWidgetMessageChars : maxDesktopMessageChars;
    return { role, text: clip(snapshot.text, limit) };
  });
}

/** Keep the snapshot payload small enough for the native panel's IPC. */
export function buildDesktopTranscript(messages: readonly DesktopMessage[], liveText: string): DesktopMessage[] {
  const bounded = messages.slice();
  const live = edgeReply(liveText.trim(), true).text;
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
