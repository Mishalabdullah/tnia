import { expect, test, type Locator, type Page } from "@playwright/test";

const mod = process.platform === "darwin" ? "Meta" : "Control";
const longDraft = Array.from({ length: 24 }, (_, index) => `Saved draft line ${index + 1}`).join("\n");

async function openComposer(page: Page) {
  await page.addInitScript((savedDraft) => {
    const initial = {
      folders: [{ id: "research", name: "Research", parentId: null, icon: "book" }],
      chats: [
        {
          id: "chat-a", title: "Moon phases", folderId: null, workingDirectory: null, provider: "codex", model: null,
          sessionId: null, messages: [{ role: "assistant", text: "Saved reply A" }],
        },
        {
          id: "chat-b", title: "Quarterly plan", folderId: "research", workingDirectory: null, provider: "codex", model: null,
          sessionId: null, messages: [{ role: "assistant", text: "Saved reply B" }],
        },
      ],
      drafts: { "chat-b": savedDraft },
      paths: {},
      connections: { codex: { model: null, models: [{ id: "gpt-5-codex", name: "GPT-5 Codex" }] } },
      defaultProvider: "codex",
      view: {
        chatId: "chat-a", folderId: null, collapsedFolders: [], provider: "codex", sidebar: true,
        accent: "blue", theme: "dark", autoMemory: true, responseStyle: "default",
      },
    };
    Object.assign(globalThis, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        async invoke(command: string, args: { revision: number; workspace: unknown }) {
          if (command === "load_workspace") return { revision: 0, workspace: initial };
          if (command === "save_workspace") return args.revision + 1;
          if (command === "list_memories") return [];
          if (command === "stop_turn") return null;
          throw new Error(`Unexpected desktop command: ${command}`);
        },
      },
    });
  }, longDraft);
  await page.goto("/");
  await expect(page.locator(".composer")).toBeVisible();
}

async function metrics(editor: Locator) {
  return editor.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      height: element.getBoundingClientRect().height,
      minHeight: Number.parseFloat(style.minHeight),
      maxHeight: Number.parseFloat(style.maxHeight),
      clientHeight: element.clientHeight,
      scrollHeight: element.scrollHeight,
      overflowY: style.overflowY,
    };
  });
}

async function paste(page: Page, editor: Locator, text: string) {
  await page.evaluate((value) => navigator.clipboard.writeText(value), text);
  await editor.focus();
  await page.keyboard.press(`${mod}+v`);
}

test("composer textarea grows and shrinks with content, wrapping, resize, and drafts", async ({ page, browserName }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  if (browserName === "chromium") await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await openComposer(page);
  const editor = page.getByRole("textbox", { name: "Message" });

  const initial = await metrics(editor);
  expect(initial.minHeight).toBeCloseTo(46, 1);
  expect(initial.maxHeight).toBeCloseTo(200, 1);
  expect(initial.height).toBeCloseTo(initial.minHeight, 0);
  expect(initial.overflowY).toBe("auto");

  await editor.focus();
  await page.keyboard.type("First line");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("Second line");
  await expect(editor).toHaveValue("First line\nSecond line");
  await expect.poll(async () => (await metrics(editor)).height).toBeGreaterThan(initial.minHeight);

  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("Third line");
  const typed = await metrics(editor);
  expect(typed.height).toBeGreaterThan(initial.minHeight);
  expect(typed.height).toBeLessThan(typed.maxHeight);

  await editor.fill("");
  await expect.poll(async () => (await metrics(editor)).height).toBeCloseTo(initial.minHeight, 0);

  const pasted = Array.from({ length: 20 }, (_, index) => `Pasted line ${index + 1}`).join("\n");
  await paste(page, editor, pasted);
  await expect(editor).toHaveValue(pasted);
  await expect.poll(async () => (await metrics(editor)).height).toBeCloseTo(200, 0);
  const capped = await metrics(editor);
  expect(capped.maxHeight).toBeCloseTo(200, 0);
  expect(capped.scrollHeight).toBeGreaterThan(capped.clientHeight);
  await editor.evaluate((element) => { element.scrollTop = element.scrollHeight; });
  expect(await editor.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);

  await page.setViewportSize({ width: 1200, height: 1000 });
  await expect.poll(async () => (await metrics(editor)).height).toBeCloseTo(250, 0);
  expect((await metrics(editor)).scrollHeight).toBeGreaterThan((await metrics(editor)).clientHeight);
  await page.setViewportSize({ width: 1200, height: 800 });
  await expect.poll(async () => (await metrics(editor)).height).toBeCloseTo(200, 0);

  await editor.fill("");
  await expect.poll(async () => (await metrics(editor)).height).toBeCloseTo(initial.minHeight, 0);
  const cleared = await metrics(editor);
  expect(cleared.scrollHeight).toBeLessThanOrEqual(cleared.clientHeight);

  const wrappingText = "wrapping words across the composer ".repeat(12).trim();
  await editor.fill(wrappingText);
  await expect.poll(async () => (await metrics(editor)).height).toBeGreaterThan(initial.minHeight);
  const wide = await metrics(editor);
  expect(wide.height).toBeLessThan(wide.maxHeight);

  await page.setViewportSize({ width: 640, height: 800 });
  await expect.poll(async () => (await metrics(editor)).height).toBeGreaterThan(wide.height);
  const narrow = await metrics(editor);
  expect(narrow.height).toBeLessThanOrEqual(narrow.maxHeight);

  await page.setViewportSize({ width: 1200, height: 800 });
  await expect.poll(async () => (await metrics(editor)).height).toBeCloseTo(wide.height, 0);
  await editor.fill("");
  await expect.poll(async () => (await metrics(editor)).height).toBeCloseTo(initial.minHeight, 0);

  await page.locator(".sidebar").getByRole("button", { name: "Quarterly plan", exact: true }).click();
  await expect(editor).toHaveValue(longDraft);
  await expect.poll(async () => (await metrics(editor)).height).toBeCloseTo(200, 0);
  const saved = await metrics(editor);
  expect(saved.scrollHeight).toBeGreaterThan(saved.clientHeight);

  await page.locator(".sidebar").getByRole("button", { name: "Moon phases", exact: true }).click();
  await expect(editor).toHaveValue("");
  await expect.poll(async () => (await metrics(editor)).height).toBeCloseTo(initial.minHeight, 0);

  await page.getByRole("button", { name: "New chat", exact: true }).click();
  await expect(page.getByRole("heading", { name: "How can I help you today?" })).toBeVisible();
  await expect.poll(async () => (await metrics(editor)).height).toBeCloseTo(52, 0);
});
