import { For } from "solid-js";
import { formatShortcut } from "./shortcuts";

export default function ShortcutKeys(props: { keys: string }) {
  return (
    <span class="shortcut-keys" aria-hidden="true">
      <For each={formatShortcut(props.keys)}>{(key) => <kbd>{key}</kbd>}</For>
    </span>
  );
}
