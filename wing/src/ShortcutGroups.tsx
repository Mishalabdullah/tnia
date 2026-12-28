import { For } from "solid-js";
import { shortcutGroups } from "./shortcuts";
import ShortcutKeys from "./ShortcutKeys";

export default function ShortcutGroups() {
  return (
    <div class="shortcut-groups">
      <For each={shortcutGroups}>{(group) => (
        <section class="shortcut-group" aria-label={group.title}>
          <h3>{group.title}</h3>
          <ul>
            <For each={group.items}>{(item) => (
              <li><span>{item.label}</span><ShortcutKeys keys={item.keys} /></li>
            )}</For>
          </ul>
        </section>
      )}</For>
    </div>
  );
}
