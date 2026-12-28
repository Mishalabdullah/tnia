import { createSignal, onMount, Show } from "solid-js";
import { invoke } from "@tauri-apps/api/core";

// KeyboardEvent.code and Carbon virtual keys both describe physical keys.
const codes: Record<string, number> = {
  KeyA: 0, KeyS: 1, KeyD: 2, KeyF: 3, KeyH: 4, KeyG: 5, KeyZ: 6, KeyX: 7, KeyC: 8, KeyV: 9,
  KeyB: 11, KeyQ: 12, KeyW: 13, KeyE: 14, KeyR: 15, KeyY: 16, KeyT: 17,
  Digit1: 18, Digit2: 19, Digit3: 20, Digit4: 21, Digit6: 22, Digit5: 23, Equal: 24, Digit9: 25,
  Digit7: 26, Minus: 27, Digit8: 28, Digit0: 29, BracketRight: 30, KeyO: 31, KeyU: 32,
  BracketLeft: 33, KeyI: 34, KeyP: 35, Enter: 36, KeyL: 37, KeyJ: 38, Quote: 39, KeyK: 40,
  Semicolon: 41, Backslash: 42, Comma: 43, Slash: 44, KeyN: 45, KeyM: 46, Period: 47,
  Space: 49, Backquote: 50, ArrowLeft: 123, ArrowRight: 124, ArrowDown: 125, ArrowUp: 126,
  F1: 122, F2: 120, F3: 99, F4: 118, F5: 96, F6: 97, F7: 98, F8: 100, F9: 101, F10: 109, F11: 103, F12: 111,
};
const names: Record<string, string> = {
  Backquote: "`", Comma: ",", Period: ".", Slash: "/", Backslash: "\\", Minus: "-", Equal: "=",
  BracketLeft: "[", BracketRight: "]", Quote: "'", Semicolon: ";", ArrowLeft: "←", ArrowRight: "→",
  ArrowUp: "↑", ArrowDown: "↓",
};
const modifiers = { Ctrl: 0x1000, Option: 0x800, Shift: 0x200, Cmd: 0x100 };
const storageKey = "wing.quakeChat.v1";
const defaultBinding = "Ctrl+Backquote";

function decode(binding: string) {
  const parts = binding.split("+");
  const code = parts.pop()!;
  if (typeof codes[code] !== "number" || !parts.every(part => Object.keys(modifiers).includes(part))) return;
  const flags = parts.reduce((bits, part) => bits | modifiers[part as keyof typeof modifiers], 0);
  if (!(flags & 0x1900)) return;
  return { key: codes[code], modifiers: flags, label: [...parts, names[code] ?? code.replace(/^(Key|Digit)/, "")].join(" + ") };
}

export function createQuakeChatShortcut(desktop: boolean) {
  const [enabled, setEnabled] = createSignal(true);
  const [binding, setBinding] = createSignal(defaultBinding);
  const [error, setError] = createSignal("");
  const [saving, setSaving] = createSignal(false);
  async function register(value: string, active = enabled()) {
    const parsed = decode(value);
    if (!parsed || !desktop || saving()) return;
    setSaving(true);
    try {
      await invoke("set_quake_chat_shortcut", { key: parsed.key, modifiers: active ? parsed.modifiers : 0 });
      setBinding(value);
      setEnabled(active);
      setError("");
      try { localStorage.setItem(storageKey, JSON.stringify({ binding: value, enabled: active })); }
      catch { setError("Shortcut changed for this session only."); }
    } catch (reason) {
      setError(String(reason));
    } finally { setSaving(false); }
  }
  onMount(() => {
    let saved: { binding?: string; enabled?: boolean } | null = null;
    try { saved = JSON.parse(localStorage.getItem(storageKey) ?? "null"); } catch { /* Use the default. */ }
    const initial = typeof saved?.binding === "string" && decode(saved.binding) ? saved.binding : defaultBinding;
    setBinding(initial);
    setEnabled(saved?.enabled !== false);
    void register(initial);
  });

  function QuakeChatShortcut() {
    const [recording, setRecording] = createSignal(false);
    const [hint, setHint] = createSignal("");
    function capture(event: KeyboardEvent) {
      if (!recording() || event.code === "Tab") return;
      event.preventDefault();
      event.stopPropagation();
      if (event.code === "Escape") { setRecording(false); return; }
      if (event.repeat || /^(Control|Meta|Alt|Shift)/.test(event.code)) return;
      const value = [event.ctrlKey && "Ctrl", event.altKey && "Option", event.shiftKey && "Shift",
        event.metaKey && "Cmd", event.code].filter(Boolean).join("+");
      if (!decode(value)) {
        setHint("Use Control, Option or Command with a letter, number or symbol.");
        return;
      }
      setRecording(false);
      void register(value);
    }
    return <div class="desktop-toggle-list">
      <div class="desktop-toggle quick-chat-setting">
        <div class="desktop-toggle-copy">
          <strong>Quake Chat</strong>
          <small aria-live="polite">{recording() ? hint() : error() || "Show or hide chat from the top of the screen in any app."}</small>
        </div>
        <button type="button" class="secondary-button" aria-label="Change Quake Chat shortcut"
          aria-pressed={recording()} disabled={!desktop || saving()}
          onClick={(event) => {
            event.currentTarget.focus();
            setHint("Press a shortcut, or Escape to cancel.");
            setRecording(!recording());
          }}
          onBlur={() => setRecording(false)} onKeyDown={capture}>
          {recording() ? "Listening…" : decode(binding())?.label}
        </button>
        <Show when={binding() !== defaultBinding || error()}>
          <button type="button" class="secondary-button" disabled={saving()} onClick={() => void register(defaultBinding)}>Reset</button>
        </Show>
        <input type="checkbox" class="desktop-switch" role="switch" aria-label="Quake Chat"
          checked={enabled()} disabled={!desktop || saving()} onChange={(event) => {
            const checked = event.currentTarget.checked;
            event.currentTarget.checked = enabled();
            void register(binding(), checked);
          }} />
      </div>
    </div>;
  }
  return { QuakeChatShortcut, enabled };
}
