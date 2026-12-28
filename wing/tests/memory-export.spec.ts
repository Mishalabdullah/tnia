import { readFile } from "node:fs/promises";
import { expect, test, type Page } from "@playwright/test";

type Memory = { id: number; key: string; text: string; kind: "core" | "memory" };
type ExportMode = "success" | "cancel" | "error";

async function openMemorySettings(page: Page, memories: Memory[], mode: ExportMode = "success") {
  await page.addInitScript(({ initialMemories, initialMode }) => {
    let currentMode: ExportMode = initialMode;
    const exportCalls: string[] = [];
    const initial = {
      folders: [], chats: [], drafts: {}, paths: {},
      connections: { codex: { model: null, models: [{ id: "test", name: "Test" }] } },
      defaultProvider: "codex",
      view: { chatId: null, folderId: null, collapsedFolders: [], provider: "codex", sidebar: true, accent: "blue", theme: "dark" },
    };
    Object.assign(globalThis, {
      isTauri: true,
      __memoryExportCalls: exportCalls,
      __setMemoryExportMode(value: ExportMode) { currentMode = value; },
      __TAURI_INTERNALS__: {
        async invoke(command: string, args?: unknown) {
          if (command === "load_workspace") return { revision: 0, workspace: initial };
          if (command === "save_workspace") return 1;
          if (command === "list_memories") return initialMemories;
          if (command === "export_memories") {
            if (!(args instanceof ArrayBuffer)) throw new Error("Memory export must use a binary envelope.");
            exportCalls.push(new TextDecoder().decode(new Uint8Array(args)));
            if (currentMode === "error") throw new Error("Disk is full.");
            if (currentMode === "cancel") return false;
            return true;
          }
          if (command === "stop_turn") return null;
          throw new Error(`Unexpected desktop command: ${command}`);
        },
      },
    });
  }, { initialMemories: memories, initialMode: mode });
  await page.goto("/");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("tab", { name: "Memory" }).click();
}

const exportCalls = (page: Page) => page.evaluate(() =>
  (globalThis as unknown as { __memoryExportCalls: string[] }).__memoryExportCalls);

test("exports every core and ordinary memory as pretty versioned JSON without UI filters", async ({ page }) => {
  const memories: Memory[] = [
    { id: 1, key: "name", text: "Alex", kind: "core" },
    ...Array.from({ length: 35 }, (_, index) => ({
      id: index + 2, key: `project_${index + 1}`, text: `Topic ${index + 1}`, kind: "memory" as const,
    })),
  ];
  await openMemorySettings(page, memories);
  const panel = page.getByRole("tabpanel");
  await expect(panel.locator("article")).toHaveCount(31);
  await panel.getByRole("searchbox", { name: "Search memories" }).fill("topic 35");
  await expect(panel.locator("article")).toHaveCount(2);

  await panel.getByRole("button", { name: "Export memories", exact: true }).click();
  await expect(panel.getByRole("status")).toHaveText("Memories exported.");
  const calls = await exportCalls(page);
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatch(/^\{\n {2}"version": 1,\n {2}"memories": \[\n/);
  expect(calls[0].endsWith("\n")).toBe(true);
  const exported = JSON.parse(calls[0]);
  expect(Object.keys(exported)).toEqual(["version", "memories"]);
  expect(exported.version).toBe(1);
  expect(exported.memories).toHaveLength(36);
  expect(exported.memories[0]).toEqual({ id: 1, key: "name", text: "Alex", kind: "core" });
  expect(exported.memories[35]).toEqual({ id: 36, key: "project_35", text: "Topic 35", kind: "memory" });
  for (const memory of exported.memories) {
    expect(Object.keys(memory)).toEqual(["id", "key", "text", "kind"]);
  }
});

test("cancelling the save dialog leaves no success or error message", async ({ page }) => {
  await openMemorySettings(page, [{ id: 1, key: "units", text: "Metric", kind: "memory" }], "cancel");
  const panel = page.getByRole("tabpanel");
  const button = panel.getByRole("button", { name: "Export memories", exact: true });
  await button.click();
  await expect.poll(async () => (await exportCalls(page)).length).toBe(1);
  await expect(button).toBeEnabled();
  await expect(panel.getByRole("status")).toHaveCount(0);
  await expect(panel.getByRole("alert")).toHaveCount(0);
});

test("export failure shows an error and re-enables the button", async ({ page }) => {
  await openMemorySettings(page, [{ id: 1, key: "units", text: "Metric", kind: "memory" }], "error");
  const panel = page.getByRole("tabpanel");
  const button = panel.getByRole("button", { name: "Export memories", exact: true });
  await button.click();
  await expect(panel.getByRole("alert")).toHaveText("Disk is full.");
  await expect(panel.getByRole("status")).toHaveCount(0);
  await expect(button).toBeEnabled();
  await expect(button).toHaveText("Export memories");
});

test("empty memories disable export and show the empty state", async ({ page }) => {
  await openMemorySettings(page, []);
  const panel = page.getByRole("tabpanel");
  await expect(panel.getByRole("button", { name: "Export memories", exact: true })).toBeDisabled();
  await expect(panel.getByText("No memories to export.")).toBeVisible();
});

test("browser fallback downloads the same versioned JSON", async ({ page }) => {
  const memories: Memory[] = [
    { id: 1, key: "name", text: "Alex", kind: "core" },
    { id: 2, key: "units", text: "Metric", kind: "memory" },
  ];
  await openMemorySettings(page, memories);
  const panel = page.getByRole("tabpanel");
  await expect(panel.getByRole("button", { name: "Export memories", exact: true })).toBeEnabled();
  await page.evaluate(() => { (globalThis as unknown as { isTauri: boolean }).isTauri = false; });

  const downloadPromise = page.waitForEvent("download");
  await panel.getByRole("button", { name: "Export memories", exact: true }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe("wing-memories.json");
  const path = await download.path();
  const contents = await readFile(path, "utf8");
  expect(contents).toBe(`${JSON.stringify({
    version: 1,
    memories: [
      { id: 1, key: "name", text: "Alex", kind: "core" },
      { id: 2, key: "units", text: "Metric", kind: "memory" },
    ],
  }, null, 2)}\n`);
  await expect(panel.getByRole("status")).toHaveText("Memories exported.");
  expect(await exportCalls(page)).toHaveLength(0);
});
