export type ShortcutItem = { id: string; label: string; keys: string };
export type ShortcutGroup = { title: string; items: ShortcutItem[] };

export const shortcutGroups: ShortcutGroup[] = [
  {
    title: "General",
    items: [
      { id: "new-chat", label: "New chat", keys: "mod+n" },
      { id: "new-folder", label: "New project", keys: "mod+shift+n" },
      { id: "search-chats", label: "Search chats", keys: "mod+k" },
      { id: "toggle-sidebar", label: "Toggle sidebar", keys: "mod+b" },
      { id: "open-settings", label: "Open settings", keys: "mod+," },
      { id: "shortcut-guide", label: "Keyboard shortcuts", keys: "mod+/" },
    ],
  },
  {
    title: "Chats & navigation",
    items: [
      { id: "previous-chat", label: "Previous chat", keys: "alt+arrowup" },
      { id: "next-chat", label: "Next chat", keys: "alt+arrowdown" },
      { id: "focus-composer", label: "Focus message box", keys: "/" },
      { id: "close", label: "Close dialog or menu", keys: "escape" },
    ],
  },
  {
    title: "Message box",
    items: [
      { id: "send", label: "Send message", keys: "enter" },
      { id: "new-line", label: "Insert a line break", keys: "shift+enter" },
      { id: "attach", label: "Attach files", keys: "mod+shift+u" },
      { id: "model-picker", label: "Choose model", keys: "mod+shift+m" },
      { id: "stop-response", label: "Stop response", keys: "mod+." },
    ],
  },
];

export const isMac = typeof navigator !== "undefined"
  && /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent);

export const modLabel = isMac ? "⌘" : "Ctrl";

export function formatShortcut(keys: string): string[] {
  return keys.split("+").map((token) => {
    switch (token) {
      case "mod": return modLabel;
      case "shift": return isMac ? "⇧" : "Shift";
      case "alt": return isMac ? "⌥" : "Alt";
      case "enter": return "Enter";
      case "escape": return "Esc";
      case "arrowup": return "↑";
      case "arrowdown": return "↓";
      default: return token.length === 1 ? token.toUpperCase() : token;
    }
  });
}

export function shortcutText(keys: string) {
  return formatShortcut(keys).join("+");
}

export function matchesShortcut(event: KeyboardEvent, keys: string): boolean {
  const parts = keys.split("+");
  const key = parts[parts.length - 1];
  const needMod = parts.includes("mod");
  const needShift = parts.includes("shift");
  const needAlt = parts.includes("alt");
  const modPressed = isMac ? event.metaKey : event.ctrlKey;
  const otherMod = isMac ? event.ctrlKey : event.metaKey;
  if (needMod !== modPressed || otherMod) return false;
  const shiftRequired = needShift || key === "?";
  if (shiftRequired !== event.shiftKey || needAlt !== event.altKey) return false;
  if (key === "enter") return event.key === "Enter";
  if (key === "escape") return event.key === "Escape";
  if (key === "arrowup") return event.key === "ArrowUp";
  if (key === "arrowdown") return event.key === "ArrowDown";
  if (/^[a-z]$/.test(key)) return event.key.toLowerCase() === key;
  return event.key === key;
}
