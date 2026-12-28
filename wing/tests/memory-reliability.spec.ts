import { expect, test, type Page } from "@playwright/test";

type Memory = { id: number; key: string; text: string; kind: "core" | "memory" };
type MemoryCall = { command: string; args: Record<string, unknown> };

type MemoryTestGlobals = {
  __memoryCalls: MemoryCall[];
  __memoryState: () => Memory[];
  __failNextMemory: (command: string, message?: string) => void;
  __mutateMemory: (id: number, patch: Partial<Omit<Memory, "id">>) => void;
  __holdNextMemory: (command: string) => void;
  __releaseMemory: (command: string) => void;
};

async function openMemorySettings(page: Page, initialMemories: Memory[]) {
  await page.addInitScript(({ seededMemories }) => {
    let memories = seededMemories.map((memory) => ({ ...memory }));
    let nextId = Math.max(0, ...memories.map((memory) => memory.id)) + 1;
    const calls: { command: string; args: unknown }[] = [];
    const failures = new Map<string, string[]>();
    const held = new Map<string, { promise: Promise<void>; release: () => void }>();
    const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
    const matchesExpected = (
      memory: { key: string; text: string; kind: string } | undefined,
      expected: { key: string; text: string; kind: string } | undefined,
    ) => Boolean(memory && expected && memory.key === expected.key
      && memory.text === expected.text && memory.kind === expected.kind);

    const workspace = {
      folders: [], chats: [], drafts: {}, paths: {},
      connections: { codex: { model: null, models: [{ id: "test", name: "Test" }] } },
      defaultProvider: "codex",
      view: {
        chatId: null, folderId: null, collapsedFolders: [], provider: "codex", sidebar: true,
        accent: "blue", theme: "dark", autoMemory: true, responseStyle: "default",
      },
    };

    Object.assign(globalThis, {
      isTauri: true,
      __memoryCalls: calls,
      __memoryState: () => clone(memories),
      __failNextMemory(command: string, message = "Temporary failure.") {
        const queue = failures.get(command) ?? [];
        queue.push(message);
        failures.set(command, queue);
      },
      __mutateMemory(id: number, patch: Record<string, unknown>) {
        memories = memories.map((memory) => memory.id === id ? { ...memory, ...patch } : memory);
      },
      __holdNextMemory(command: string) {
        let release: (() => void) | undefined;
        const promise = new Promise<void>((resolve) => { release = resolve; });
        held.set(command, { promise, release: () => release?.() });
      },
      __releaseMemory(command: string) {
        const gate = held.get(command);
        if (!gate) return;
        held.delete(command);
        gate.release();
      },
      __TAURI_INTERNALS__: {
        async invoke(command: string, args?: Record<string, unknown>) {
          if (command === "load_workspace") return { revision: 0, workspace };
          if (command === "save_workspace") return 1;
          if (command === "stop_turn") return null;
          calls.push({ command, args: clone(args ?? {}) });
          if (command === "list_memories") return clone(memories);
          const gate = held.get(command);
          if (gate) await gate.promise;
          const queuedFailure = failures.get(command)?.shift();
          if (queuedFailure) throw new Error(queuedFailure);
          if (command === "add_memory") {
            const key = String(args?.key ?? "").toLowerCase();
            if (memories.some((memory) => memory.key.toLowerCase() === key)) {
              throw new Error("A memory with this key already exists.");
            }
            const entry = {
              id: nextId++, key: String(args?.key ?? ""), text: String(args?.text ?? ""),
              kind: args?.kind === "core" ? "core" as const : "memory" as const,
            };
            memories = [...memories, entry];
            return clone(memories);
          }
          if (command === "update_memory") {
            const id = Number(args?.id);
            const current = memories.find((memory) => memory.id === id);
            if (!current) throw new Error("That memory no longer exists.");
            const expected = args?.expected as Memory | undefined;
            if (!matchesExpected(current, expected)) {
              throw new Error("This memory changed since you started editing. Refresh memories and review your changes before saving.");
            }
            const key = String(args?.key ?? "");
            if (memories.some((memory) => memory.id !== id && memory.key.toLowerCase() === key.toLowerCase())) {
              throw new Error("A memory with this key already exists.");
            }
            const entry: Memory = { id, key, text: String(args?.text ?? ""), kind: args?.kind === "core" ? "core" : "memory" };
            memories = memories.map((memory) => memory.id === id ? entry : memory);
            return clone(memories);
          }
          if (command === "delete_memory") {
            const id = Number(args?.id);
            const current = memories.find((memory) => memory.id === id);
            if (!current) throw new Error("That memory no longer exists.");
            const expected = args?.expected as Memory | undefined;
            if (!matchesExpected(current, expected)) {
              throw new Error("This memory changed since you opened delete. Refresh memories and review before deleting.");
            }
            memories = memories.filter((memory) => memory.id !== id);
            return clone(memories);
          }
          throw new Error(`Unexpected desktop command: ${command}`);
        },
      },
    });
  }, { seededMemories: initialMemories });
  await page.goto("/");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("tab", { name: "Memory" }).click();
  const panel = page.getByRole("tabpanel");
  if (initialMemories.length) await expect(panel.locator("article")).toHaveCount(initialMemories.length);
  else await expect(panel.getByText("No memories to export.")).toBeVisible();
  return panel;
}

const memoryState = (page: Page) => page.evaluate(() =>
  (globalThis as unknown as MemoryTestGlobals).__memoryState());

const memoryCalls = (page: Page, command: string) => page.evaluate((wanted) =>
  (globalThis as unknown as MemoryTestGlobals).__memoryCalls.filter((call) => call.command === wanted), command);

const mutateMemory = (page: Page, id: number, patch: Partial<Omit<Memory, "id">>) => page.evaluate(({ targetId, changes }) => {
  (globalThis as unknown as MemoryTestGlobals).__mutateMemory(targetId, changes);
}, { targetId: id, changes: patch });

test("stale manual update sends the original expectation, rejects the conflict, and preserves the draft", async ({ page }) => {
  const panel = await openMemorySettings(page, [
    { id: 1, key: "units", text: "Metric", kind: "memory" },
  ]);
  await panel.getByLabel("Edit units").click();
  await panel.getByLabel("Memory value").fill("Celsius");
  await mutateMemory(page, 1, { text: "Kelvin (saved elsewhere)" });

  await panel.getByText("Save changes").click();
  await expect(panel.getByRole("alert")).toContainText("changed");
  await expect(panel.getByLabel("Memory key")).toHaveValue("units");
  await expect(panel.getByLabel("Memory value")).toHaveValue("Celsius");
  await expect(panel.getByText("Save changes")).toBeEnabled();
  expect(await memoryState(page)).toEqual([
    { id: 1, key: "units", text: "Kelvin (saved elsewhere)", kind: "memory" },
  ]);

  const calls = await memoryCalls(page, "update_memory");
  expect(calls).toHaveLength(1);
  expect(calls[0].args).toMatchObject({
    id: 1, key: "units", text: "Celsius", kind: "memory",
    expected: { key: "units", text: "Metric", kind: "memory" },
  });
});

test("stale delete confirmation uses the captured original snapshot and cannot delete a changed memory", async ({ page }) => {
  const panel = await openMemorySettings(page, [
    { id: 1, key: "units", text: "Metric", kind: "memory" },
  ]);
  await panel.getByLabel("Delete units").click();
  await expect(panel.getByText("Confirm delete")).toBeVisible();
  await mutateMemory(page, 1, { text: "Changed elsewhere" });

  await panel.getByText("Confirm delete").click();
  await expect(panel.getByRole("alert")).toContainText("changed");
  await expect(panel.locator("article")).toHaveCount(1);
  await expect(panel.getByText("Confirm delete")).toBeVisible();
  expect(await memoryState(page)).toEqual([
    { id: 1, key: "units", text: "Changed elsewhere", kind: "memory" },
  ]);

  const calls = await memoryCalls(page, "delete_memory");
  expect(calls).toHaveLength(1);
  expect(calls[0].args).toMatchObject({
    id: 1,
    expected: { key: "units", text: "Metric", kind: "memory" },
  });
  await panel.getByText("Cancel").click();
  await expect(panel.getByText("Confirm delete")).toHaveCount(0);
});

test("failed manual update preserves the draft and retries with the same original expectation", async ({ page }) => {
  const panel = await openMemorySettings(page, [
    { id: 1, key: "units", text: "Metric", kind: "memory" },
  ]);
  await panel.getByLabel("Edit units").click();
  await panel.getByLabel("Memory value").fill("Celsius");
  await page.evaluate(() => {
    (globalThis as unknown as MemoryTestGlobals).__failNextMemory("update_memory", "Disk temporarily busy.");
  });

  await panel.getByText("Save changes").click();
  await expect(panel.getByRole("alert")).toHaveText("Disk temporarily busy.");
  await expect(panel.getByLabel("Memory key")).toHaveValue("units");
  await expect(panel.getByLabel("Memory value")).toHaveValue("Celsius");
  await expect(panel.getByLabel("Memory value")).toBeEnabled();
  expect(await memoryState(page)).toEqual([
    { id: 1, key: "units", text: "Metric", kind: "memory" },
  ]);

  await panel.getByText("Save changes").click();
  await expect(panel.getByRole("alert")).toHaveCount(0);
  await expect(panel.getByLabel("Memory value")).toHaveCount(0);
  await expect(panel.locator("article")).toContainText("Celsius");
  expect(await memoryState(page)).toEqual([
    { id: 1, key: "units", text: "Celsius", kind: "memory" },
  ]);

  const calls = await memoryCalls(page, "update_memory");
  expect(calls).toHaveLength(2);
  for (const call of calls) {
    expect(call.args).toMatchObject({
      id: 1, key: "units", text: "Celsius", kind: "memory",
      expected: { key: "units", text: "Metric", kind: "memory" },
    });
  }
});

test("failed manual add preserves fields and retries cleanly", async ({ page }) => {
  const panel = await openMemorySettings(page, []);
  await panel.getByLabel("New memory").click();
  await panel.getByLabel("Memory key").fill("units");
  await panel.getByLabel("Memory value").fill("Celsius");
  await page.evaluate(() => {
    (globalThis as unknown as MemoryTestGlobals).__failNextMemory("add_memory", "Disk is full.");
  });

  await panel.getByText("Add memory").click();
  await expect(panel.getByRole("alert")).toHaveText("Disk is full.");
  await expect(panel.getByLabel("Memory key")).toHaveValue("units");
  await expect(panel.getByLabel("Memory value")).toHaveValue("Celsius");
  await expect(panel.getByLabel("Memory value")).toBeEnabled();

  await panel.getByText("Add memory").click();
  await expect(panel.getByRole("alert")).toHaveCount(0);
  await expect(panel.getByLabel("Memory value")).toHaveCount(0);
  await expect(panel.locator("article")).toContainText("Celsius");
  expect(await memoryState(page)).toEqual([
    { id: 1, key: "units", text: "Celsius", kind: "memory" },
  ]);
});

test("busy manual updates disable controls and only send one request", async ({ page }) => {
  const panel = await openMemorySettings(page, [
    { id: 1, key: "units", text: "Metric", kind: "memory" },
  ]);
  await panel.getByLabel("Edit units").click();
  await panel.getByLabel("Memory value").fill("Celsius");
  await page.evaluate(() => {
    (globalThis as unknown as MemoryTestGlobals).__holdNextMemory("update_memory");
  });

  await panel.getByText("Save changes").click();
  await expect.poll(async () => (await memoryCalls(page, "update_memory")).length).toBe(1);
  await expect(panel.getByText("Save changes")).toBeDisabled();
  await expect(panel.getByLabel("Memory value")).toBeDisabled();
  await expect(panel.getByLabel("Memory key")).toBeDisabled();
  await page.evaluate(() => {
    const form = document.querySelector<HTMLFormElement>(".memory-settings form");
    form?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
  expect(await memoryCalls(page, "update_memory")).toHaveLength(1);

  await page.evaluate(() => {
    (globalThis as unknown as MemoryTestGlobals).__releaseMemory("update_memory");
  });
  await expect(panel.getByLabel("Memory value")).toHaveCount(0);
  await expect(panel.locator("article")).toContainText("Celsius");
  const calls = await memoryCalls(page, "update_memory");
  expect(calls).toHaveLength(1);
  for (const call of calls) {
    expect(call.args).toMatchObject({
      id: 1, key: "units", text: "Celsius", kind: "memory",
      expected: { key: "units", text: "Metric", kind: "memory" },
    });
  }
});
