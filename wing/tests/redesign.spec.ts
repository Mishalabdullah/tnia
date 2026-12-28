import { expect, test, type Page } from "@playwright/test";
import palettes from "../src/omarchy.json" with { type: "json" };

const mod = process.platform === "darwin" ? "Meta" : "Control";

type Fixture = {
  view?: Record<string, unknown>;
  chats?: unknown[];
  folders?: unknown[];
};

const defaultFolders = [
  { id: "research", name: "Research", parentId: null, icon: "book" },
];

const defaultChats = [
  {
    id: "chat-a", title: "Moon phases", folderId: null, workingDirectory: null, provider: "codex", model: null,
    sessionId: null, messages: [{ role: "assistant", text: "Saved reply A" }],
  },
  {
    id: "chat-b", title: "Quarterly plan", folderId: "research", workingDirectory: null, provider: "codex", model: null,
    sessionId: null, messages: [{ role: "assistant", text: "Saved reply B" }],
  },
];

async function openWorkspace(page: Page, fixture: Fixture = {}) {
  await page.addInitScript(({ view, chats, folders }) => {
    const initial = {
      folders: folders ?? [{ id: "research", name: "Research", parentId: null, icon: "book" }],
      chats: chats ?? [
        {
          id: "chat-a", title: "Moon phases", folderId: null, workingDirectory: null, provider: "codex", model: null,
          sessionId: null, messages: [{ role: "assistant", text: "Saved reply A" }],
        },
        {
          id: "chat-b", title: "Quarterly plan", folderId: "research", workingDirectory: null, provider: "codex", model: null,
          sessionId: null, messages: [{ role: "assistant", text: "Saved reply B" }],
        },
      ],
      drafts: {}, paths: {},
      connections: { codex: { model: null, models: [{ id: "gpt-5-codex", name: "GPT-5 Codex" }] } },
      defaultProvider: "codex",
      view: { chatId: null, folderId: null, collapsedFolders: [], provider: "codex", sidebar: true, accent: "blue", theme: "dark", ...view },
    };
    const storageKey = "fixture-redesign-workspace";
    type Fields = { key: string; text: string; kind: string };
    type Memory = Fields & { id: number };
    const matchesExpected = (memory: Memory | undefined, expected: Fields | undefined) =>
      Boolean(memory && expected && memory.key === expected.key
        && memory.text === expected.text && memory.kind === expected.kind);
    let memories: Memory[] = [];
    Object.assign(globalThis, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        async invoke(command: string, args: Fields & {
          revision: number; workspace: unknown; id: number; expected?: Fields;
        }) {
          if (command === "list_memories") return memories;
          if (command === "add_memory") {
            const entry = { id: args.id ?? memories.length + 1, key: args.key, text: args.text, kind: args.kind };
            return memories = [...memories, entry];
          }
          if (command === "update_memory") {
            if (!matchesExpected(memories.find(m => m.id === args.id), args.expected)) {
              throw new Error("This memory changed since you started editing.");
            }
            const entry = { id: args.id, key: args.key, text: args.text, kind: args.kind };
            return memories = memories.map(m => m.id === args.id ? entry : m);
          }
          if (command === "delete_memory") {
            if (!matchesExpected(memories.find(m => m.id === args.id), args.expected)) {
              throw new Error("This memory changed since you opened delete.");
            }
            return memories = memories.filter(m => m.id !== args.id);
          }
          if (command === "load_workspace") {
            const stored = sessionStorage.getItem(storageKey);
            return { revision: 0, workspace: stored ? JSON.parse(stored) : initial };
          }
          if (command === "save_workspace") {
            sessionStorage.setItem(storageKey, JSON.stringify(args.workspace));
            return args.revision + 1;
          }
          if (command === "stop_turn") return null;
          throw new Error(`Unexpected desktop command: ${command}`);
        },
      },
    });
  }, { view: fixture.view ?? {}, chats: fixture.chats ?? null, folders: fixture.folders ?? null });
  await page.goto("/");
  await expect(page.locator(".composer")).toBeVisible();
}

async function savedWorkspace(page: Page) {
  return page.evaluate(() => {
    const stored = sessionStorage.getItem("fixture-redesign-workspace");
    return stored ? JSON.parse(stored) : null;
  });
}

test("Tokyo Night is the default and all Omarchy schemes apply, reset and persist", async ({ page }) => {
  await page.setViewportSize({ width: 980, height: 720 });
  await openWorkspace(page, { view: { theme: null, accent: null } });
  const root = page.locator("html");
  await expect(root).toHaveAttribute("data-theme-mode", "tokyo-night");
  await expect(page.locator("main.workspace")).toHaveCSS("background-color", "rgb(26, 27, 38)");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const settings = page.locator("dialog.settings-dialog");
  await settings.getByRole("tab", { name: "Appearance" }).click();
  const buttons = settings.getByRole("group", { name: "Omarchy color schemes" }).getByRole("button");
  await expect(buttons).toHaveCount(19);
  await expect(settings.locator(".appearance-preview, .accent-grid")).toHaveCount(0);
  const filter = (name: string) => settings.getByRole("button", { name, exact: true }).click();
  await filter("Light");
  await expect(buttons).toHaveCount(5);
  await expect(root).toHaveAttribute("data-theme-mode", "tokyo-night");
  for (const [name, palette] of Object.entries(palettes)) {
    await filter(palette.mode === "light" ? "Light" : "Dark");
    const button = settings.locator(`[data-scheme="${name}"]`);
    await expect(button.locator(".scheme-stripe span")).toHaveCount(7);
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await expect(root).toHaveAttribute("data-theme-mode", name);
    await expect(root).toHaveAttribute("data-theme", palette.mode);
    expect(await root.evaluate(el => ["--workspace-bg", "--text", "--accent"].map(key =>
      getComputedStyle(el).getPropertyValue(key).trim()))).toEqual([palette.background, palette.foreground, palette.accent]);
  }
  await filter("Dark");
  await settings.getByRole("button", { name: "Nord", exact: true }).click();
  await expect.poll(async () => (await savedWorkspace(page))?.view.theme).toBe("nord");
  await page.reload();
  await expect(root).toHaveAttribute("data-theme-mode", "nord");
  await expect(page.locator("main.workspace")).toHaveCSS("background-color", "rgb(46, 52, 64)");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await settings.getByRole("tab", { name: "Appearance" }).click();
  await expect(root).toHaveCSS("--accent", palettes.nord.accent);
  await expect(buttons).toHaveCount(19);
});

test("legacy light settings migrate to a light scheme without accent overrides", async ({ page }) => {
  await openWorkspace(page, { view: { theme: "light", accent: "violet" } });
  await expect(page.locator("html")).toHaveAttribute("data-theme-mode", "catppuccin-latte");
  await expect(page.locator("html")).toHaveCSS("--accent", palettes["catppuccin-latte"].accent);
});

test("keyboard shortcuts toggle the sidebar, open dialogs, and respect modal focus", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openWorkspace(page);
  const editor = page.getByRole("textbox", { name: "Message" });

  await page.locator("main.workspace").click({ position: { x: 900, y: 120 } });
  await page.keyboard.press("/");
  await expect(editor).toBeFocused();

  await page.keyboard.press(`${mod}+b`);
  const show = page.getByRole("button", { name: "Show sidebar" });
  await expect(page.locator(".sidebar")).toHaveCount(0);
  await expect(show).toBeFocused();
  await page.keyboard.press(`${mod}+b`);
  const hide = page.getByRole("button", { name: "Hide sidebar" });
  await expect(page.locator(".sidebar")).toBeVisible();
  await expect(hide).toBeFocused();

  await page.locator(".sidebar").getByRole("button", { name: "Moon phases", exact: true }).click();
  await expect(page.getByRole("log")).toContainText("Saved reply A");
  await editor.fill("Follow-up");
  await page.keyboard.press(`${mod}+n`);
  await expect(page.getByRole("heading", { name: "How can I help you today?" })).toBeVisible();
  await expect(editor).toBeFocused();

  await page.keyboard.press("Shift+?");
  await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toHaveCount(0);

  await page.locator("main.workspace").click({ position: { x: 900, y: 120 } });
  await page.keyboard.press("Shift+?");
  const guide = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(guide).toBeVisible();
  await expect(guide.getByText("Search chats")).toBeVisible();
  await page.keyboard.press(`${mod}+b`);
  await expect(page.locator(".sidebar")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(guide).toBeHidden();
  await expect(editor).toBeFocused();

  await page.keyboard.press(`${mod}+,`);
  const settings = page.getByRole("dialog", { name: "Provider settings" });
  await expect(settings).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(settings).toBeHidden();
  await expect(editor).toBeFocused();

  await page.keyboard.press(`${mod}+Shift+n`);
  const folderDialog = page.getByRole("dialog", { name: "New project" });
  await expect(folderDialog).toBeVisible();
  await expect(folderDialog.getByRole("textbox", { name: "Project name" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(folderDialog).toBeHidden();

  await page.keyboard.press(`${mod}+m`);
  await expect(page.getByRole("searchbox", { name: "Search models" })).toHaveCount(0);
  await page.keyboard.press(`${mod}+Shift+m`);
  const search = page.getByRole("searchbox", { name: "Search models" });
  await expect(search).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(search).toBeHidden();
  await expect(page.getByRole("button", { name: "Chat model: CLI default" })).toBeFocused();
});

test("renaming a saved project keeps its chats and supports subprojects", async ({ page }) => {
  await openWorkspace(page);
  const projects = page.getByRole("list", { name: "Projects", exact: true });
  await projects.getByRole("button", { name: "Edit project: Research" }).click();
  await page.getByRole("textbox", { name: "Project name" }).fill("Design");
  await page.getByRole("button", { name: "Save project" }).click();
  await projects.getByRole("button", { name: "Edit project: Design" }).click();
  await page.getByRole("button", { name: "New subproject" }).click();
  await page.getByRole("textbox", { name: "Project name" }).fill("Icons");
  await page.getByRole("button", { name: "Create project" }).click();
  const contents = projects.getByRole("list", { name: "Contents of Design" });
  await expect(contents.getByRole("button", { name: "Icons", exact: true })).toBeVisible();
  await expect(contents.getByRole("button", { name: "Quarterly plan", exact: true })).toBeVisible();
});

test("chat search opens from the keyboard, filters, and switches chats with focus restored", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openWorkspace(page, { view: { chatId: "chat-b" } });
  const editor = page.getByRole("textbox", { name: "Message" });
  await expect(page.getByRole("log")).toContainText("Saved reply B");
  await editor.focus();

  await page.keyboard.press(`${mod}+k`);
  const dialog = page.getByRole("dialog", { name: "Search chats" });
  const input = dialog.getByRole("combobox", { name: "Search chats" });
  await expect(dialog).toBeVisible();
  await expect(input).toBeFocused();
  await input.fill("moon");
  const moon = dialog.getByRole("option", { name: /Moon phases/ });
  await expect(moon).toBeVisible();
  await expect(dialog.getByRole("option")).toHaveCount(1);
  await input.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("log")).toContainText("Saved reply A");
  await expect(editor).toBeFocused();

  await page.keyboard.press(`${mod}+k`);
  await expect(input).toHaveValue("");
  await expect(dialog.getByRole("option", { name: /Moon phases/ })).toHaveAttribute("aria-selected", "true");
  await input.press("ArrowDown");
  await expect(dialog.getByRole("option", { name: /Quarterly plan/ })).toHaveAttribute("aria-selected", "true");
  await input.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("log")).toContainText("Saved reply B");
  await expect(editor).toBeFocused();

  await page.keyboard.press(`${mod}+k`);
  await expect(input).toBeFocused();
  await input.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(editor).toBeFocused();
});

test("response style persists independently of memory", async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 520 });
  await openWorkspace(page, { view: { autoMemory: false } });
  const open = async () => {
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("tab", { name: "Response style" }).click();
  };
  await open();
  await expect(page.getByRole("radio", { name: "Default" })).toBeChecked();
  for (const name of ["Formal", "Casual", "Concise", "Elaborate"]) {
    const option = page.getByRole("radio", { name });
    await option.check();
    await expect(option).toBeChecked();
  }
  await page.reload();
  await open();
  await expect(page.getByRole("radio", { name: "Elaborate" })).toBeChecked();
  await page.getByRole("tab", { name: "Memory" }).click();
  await expect(page.getByRole("checkbox", { name: /Automatically save/ })).not.toBeChecked();
  await expect(page.getByRole("tabpanel").locator("article")).toHaveCount(0);
});

test("memory settings save, reopen, edit and confirm deletion", async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 520 });
  await openWorkspace(page);
  const open = async () => {
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("tab", { name: "Memory" }).click();
  };
  await open();
  const panel = page.getByRole("tabpanel");
  const automatic = panel.getByRole("checkbox", { name: "Automatically save and update memories" });
  await expect(automatic).toBeChecked();
  await automatic.uncheck();
  await panel.getByLabel("Add core detail").click();
  await panel.getByLabel("Memory key").fill("units");
  await panel.getByLabel("Memory value").fill("metric");
  await panel.getByText("Add memory").click();
  await expect(panel.getByRole("region", { name: "Core memory" }).locator("article")).toContainText("metric");
  await page.keyboard.press("Escape");
  await open();
  await panel.getByLabel("Edit units").click();
  await panel.getByLabel("Memory type").selectOption("memory");
  await panel.getByLabel("Memory value").fill("Celsius");
  await panel.getByText("Save changes").click();
  await expect(panel.getByRole("region", { name: "Memory", exact: true }).locator("article")).toContainText("Celsius");
  await panel.getByLabel("Delete units").click();
  await panel.getByText("Cancel").click();
  await panel.getByLabel("Delete units").click();
  await panel.getByText("Confirm delete").click();
  await expect(panel.locator("article")).toHaveCount(0);
  await page.reload();
  await open();
  await expect(automatic).not.toBeChecked();
});

test("memory search reaches entries beyond the first page without a storage cap", async ({ page }) => {
  await openWorkspace(page);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("tab", { name: "Memory" }).click();
  const panel = page.getByRole("tabpanel");
  for (let i = 1; i <= 31; i++) {
    await panel.getByLabel("New memory").click();
    await panel.getByLabel("Memory key").fill(`project_${i}`);
    await panel.getByLabel("Memory value").fill(`Topic ${i}`);
    await panel.getByText("Add memory").click();
  }
  await expect(panel.getByText("31", { exact: true })).toBeVisible();
  await expect(panel.locator("article")).toHaveCount(30);
  await panel.getByRole("searchbox").fill("topic 31");
  await expect(panel.locator("article")).toHaveCount(1);
  await expect(panel.locator("article")).toContainText("project 31");
});

test("settings tabs support arrow keys and Escape returns focus to the opener", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openWorkspace(page);
  const trigger = page.getByRole("button", { name: "Settings", exact: true });
  await trigger.click();
  await expect(page.getByRole("dialog", { name: "Provider settings" })).toBeVisible();
  const settings = page.locator("dialog.settings-dialog");
  const providers = settings.getByRole("tab", { name: "Providers" });
  await providers.focus();
  await page.keyboard.press("ArrowDown");
  await expect(settings.getByRole("tab", { name: "Appearance" })).toBeFocused();
  await expect(page.getByRole("dialog", { name: "Appearance settings" })).toBeVisible();
  await page.keyboard.press("ArrowDown");
  await expect(settings.getByRole("tab", { name: "Shortcuts" })).toBeFocused();
  await expect(page.getByRole("dialog", { name: "Keyboard shortcuts" })).toBeVisible();
  await page.keyboard.press("Home");
  await expect(providers).toBeFocused();
  await expect(page.getByRole("dialog", { name: "Provider settings" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(settings).toBeHidden();
  await expect(trigger).toBeFocused();
});

test("connected home stays minimal and send activates with text", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openWorkspace(page, { view: { folderId: "research" } });
  await expect(page.getByRole("heading", { name: "How can I help you today?" })).toBeVisible();
  await expect(page.locator(".composer-folder")).toContainText("Research");
  await expect(page.locator(".empty-mark, .suggestions, .suggestion, .composer-note")).toHaveCount(0);
  await expect(page.locator(".empty-copy p")).toHaveCount(0);

  const editor = page.getByRole("textbox", { name: "Message" });
  await expect(editor).toHaveAttribute("placeholder", "Ask me anything…");
  const send = page.getByRole("button", { name: "Send message" });
  await expect(send).toBeDisabled();
  await expect(send).toHaveCSS("border-radius", "50%");
  await expect(send).not.toHaveCSS("background-color", "rgb(122, 162, 247)");
  await editor.fill("Ready");
  await expect(send).toBeEnabled();
  await expect(send).toHaveCSS("background-color", "rgb(122, 162, 247)");
  await editor.clear();
  await expect(page.getByRole("button", { name: /prompts/i })).toHaveCount(0);
});

test("shortcut guide is discoverable from the sidebar and its keyboard hint stays out of button names", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openWorkspace(page);
  const trigger = page.getByRole("button", { name: "Shortcut guide", exact: true });
  await expect(trigger).toBeVisible();
  await trigger.click();
  const guide = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  await expect(guide).toBeVisible();
  for (const group of ["General", "Chats & navigation", "Message box"]) {
    await expect(guide.getByRole("region", { name: group })).toBeVisible();
  }
  await guide.getByRole("button", { name: "Done", exact: true }).click();
  await expect(guide).toBeHidden();
  await expect(trigger).toBeFocused();
});
