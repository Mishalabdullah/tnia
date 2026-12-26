import { expect, test, type Page } from "@playwright/test";

type Snapshot = {
  pickers?: { model: string };
  chats?: { id: string; title: string; provider: string; project: string; running: boolean }[];
  dock: boolean;
  dockSide: "left" | "right";
  notch: boolean;
  chime: boolean;
  active: string;
  title: string;
  provider: string;
  messages: { role: string; text: string }[];
  running: number;
  busy: boolean;
  blocked: string;
  completion: number;
  accent: string;
  ack: string;
  imageError?: string;
};

type TestWindow = Window & {
  __desktopSnapshots: Snapshot[];
  __desktopCalls: number;
  __desktopListenerReady: boolean;
  __runs: unknown[];
  __stops: string[];
  __savedWorkspace: Record<string, any> | null;
  __setFailSave: (value: boolean) => void;
  __holdSnapshots: () => void;
  __releaseSnapshots: () => void;
  __streamText: (text: string) => void;
  __finishTurn: (result: unknown) => void;
  __dispatchDesktopAction: (payload: unknown) => void;
};

async function openDesktop(page: Page, options: { connected?: boolean; workspace?: unknown } = {}) {
  const connected = options.connected !== false;
  await page.addInitScript(({ connected, workspace }) => {
    type Callback = (value: unknown) => void;
    const callbacks = new Map<number, Callback>();
    const listeners = new Map<string, { callback: Callback; eventId: number }>();
    const w = window as unknown as TestWindow & {
      __turn: { callback?: Callback; index: number; resolve: (value: unknown) => void } | null;
      __snapshotHold: Promise<void> | null;
      __snapshotResolver: (() => void) | null;
    };
    let callbackId = 0;
    let eventId = 0;
    let revision = 0;
    let attachmentId = 0;
    w.__desktopSnapshots = [];
    w.__desktopCalls = 0;
    w.__desktopListenerReady = false;
    w.__runs = [];
    w.__stops = [];
    w.__savedWorkspace = null;
    w.__turn = null;
    w.__snapshotHold = null;
    w.__snapshotResolver = null;
    let failSave = false;
    w.__setFailSave = (value: boolean) => { failSave = value; };
    w.__holdSnapshots = () => {
      w.__snapshotHold = new Promise<void>((resolve) => { w.__snapshotResolver = resolve; });
    };
    w.__releaseSnapshots = () => {
      const resolve = w.__snapshotResolver;
      w.__snapshotHold = null;
      w.__snapshotResolver = null;
      resolve?.();
    };
    w.__dispatchDesktopAction = (payload: unknown) => {
      const listener = listeners.get("desktop-action");
      if (!listener) throw new Error("No desktop-action listener");
      listener.callback({ event: "desktop-action", id: listener.eventId, payload });
    };
    w.__streamText = (text: string) => {
      const turn = w.__turn;
      if (!turn) throw new Error("No running turn");
      turn.callback?.({ index: turn.index++, message: { kind: "text", text } });
    };
    w.__finishTurn = (result: unknown) => {
      const turn = w.__turn;
      if (!turn) throw new Error("No running turn");
      turn.callback?.({ index: turn.index++, end: true });
      w.__turn = null;
      turn.resolve(result);
    };
    const initial = workspace ?? {
      folders: [{ id: "research", name: "Research", parentId: null, icon: "book" }],
      drafts: {}, paths: {},
      connections: connected ? { codex: { model: null, models: [{ id: "test", name: "Test model" }] } } : {},
      defaultProvider: connected ? "codex" : null,
      view: {
        chatId: "chat-a", folderId: null, collapsedFolders: [], provider: connected ? "codex" : null,
        sidebar: true, accent: "blue", theme: "dark", autoMemory: true, responseStyle: "default",
      },
      chats: [
        {
          id: "chat-a", title: "Moon phases", folderId: null, workingDirectory: null, provider: "codex",
          model: null, sessionId: null,
          messages: [{ role: "user", text: "Earlier question" }, { role: "assistant", text: "Saved reply A" }],
        },
        {
          id: "chat-b", title: "Quarterly plan", folderId: "research", workingDirectory: null, provider: "codex",
          model: null, sessionId: null,
          messages: [{ role: "assistant", text: "Saved reply B" }],
        },
      ],
    };
    Object.assign(globalThis, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        transformCallback(callback: Callback) {
          callbacks.set(++callbackId, callback);
          return callbackId;
        },
        unregisterCallback(id: number) { callbacks.delete(id); },
        async invoke(command: string, args: any) {
          if (command === "set_quake_chat_shortcut") {
            if (args.key === 8) throw new Error("Shortcut unavailable.");
            sessionStorage.setItem("registeredShortcut", JSON.stringify(args));
            return null;
          }
          if (command === "load_workspace") return { revision, workspace: initial };
          if (command === "save_workspace") {
            if (failSave) throw new Error("Workspace SQLite unavailable");
            revision = args.revision + 1;
            w.__savedWorkspace = args.workspace;
            return revision;
          }
          if (command === "plugin:event|listen") {
            const id = ++eventId;
            listeners.set(args.event, { callback: callbacks.get(args.handler)!, eventId: id });
            if (args.event === "desktop-action") w.__desktopListenerReady = true;
            return id;
          }
          if (command === "plugin:event|unlisten") return null;
          if (command === "desktop_snapshot") {
            w.__desktopCalls++;
            w.__desktopSnapshots.push(args.snapshot);
            if (w.__snapshotHold) await w.__snapshotHold;
            return null;
          }
          if (command === "store_attachment" && args instanceof ArrayBuffer) {
            const length = new DataView(args).getUint32(0, true);
            const manifest = JSON.parse(new TextDecoder().decode(new Uint8Array(args, 4, length)));
            const id = (++attachmentId).toString(16).padStart(32, "0");
            return {
              id, name: manifest.name, ...(["png", "jpeg"].includes(manifest.format)
                ? { kind: "image", mediaType: `image/${manifest.format}` }
                : { kind: "document", mediaType: "text/plain" }),
              byteLength: args.byteLength, textChars: Array.from(manifest.text).length, warnings: manifest.warnings,
            };
          }
          if (command === "run_turn") {
            w.__runs.push(args.request);
            const callback = callbacks.get(Number(args.events.id));
            return await new Promise((resolve) => {
              w.__turn = { callback, index: 0, resolve };
            });
          }
          if (command === "stop_turn") {
            w.__stops.push(args.id);
            return null;
          }
          if (command === "list_memories") return [];
          throw new Error(`Unexpected desktop command: ${command}`);
        },
      },
    });
  }, { connected, workspace: options.workspace ?? null });
  await page.goto("/");
  await expect(page.locator(".composer")).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as unknown as TestWindow).__desktopListenerReady)).toBe(true);
}

async function snapshots(page: Page) {
  return page.evaluate(() => (window as unknown as TestWindow).__desktopSnapshots);
}

async function latest(page: Page) {
  const list = await snapshots(page);
  return list[list.length - 1];
}

async function waitForSnapshot(page: Page, check: (snapshot: Snapshot) => boolean) {
  await expect.poll(async () => {
    const snapshot = await latest(page);
    return Boolean(snapshot && check(snapshot));
  }).toBe(true);
  return latest(page);
}

const runCount = (page: Page) => page.evaluate(() => (window as unknown as TestWindow).__runs.length);
const stops = (page: Page) => page.evaluate(() => (window as unknown as TestWindow).__stops);

async function dispatch(page: Page, payload: unknown) {
  await page.evaluate((action) => (window as unknown as TestWindow).__dispatchDesktopAction(action), payload);
}

test("publishes a complete bounded snapshot and coalesces live text while the main window is hidden", async ({ page }) => {
  const messages = Array.from({ length: 36 }, (_, index) => ({
    role: index % 2 === 0 ? "user" : "assistant",
    text: `Message ${index + 1} ${"z".repeat(index === 35 ? 9000 : 1800)}`,
  }));
  await openDesktop(page, {
    workspace: {
      folders: [], drafts: {}, paths: {},
      connections: { codex: { model: null, models: [{ id: "test", name: "Test model" }] } },
      defaultProvider: "codex",
      view: {
        chatId: "chat-a", folderId: null, collapsedFolders: [], provider: "codex",
        sidebar: true, accent: "blue", theme: "dark", autoMemory: true, responseStyle: "default",
      },
      chats: [{
        id: "chat-a", title: "Moon phases", folderId: null, workingDirectory: null, provider: "codex",
        model: null, sessionId: null, messages,
      }],
    },
  });
  const snapshot = await waitForSnapshot(page, (item) => item.active === "chat-a" && item.blocked === "");
  expect(snapshot).toMatchObject({
    dock: true, dockSide: "right", notch: true, chime: true, active: "chat-a", title: "Moon phases", provider: "codex",
    running: 0, busy: false, blocked: "", completion: 0, accent: "#4285f4", ack: "",
  });
  expect(snapshot.messages.length).toBeLessThanOrEqual(24);
  expect(snapshot.messages.length).toBeLessThan(24);
  expect(snapshot.messages.every((message) => message.text.length <= 4000)).toBe(true);
  expect(snapshot.messages.reduce((total, message) => total + message.text.length, 0)).toBeLessThanOrEqual(24000);
  const last = snapshot.messages[snapshot.messages.length - 1];
  expect(last.role).toBe("assistant");
  expect(last.text.startsWith("Message 36 ")).toBe(true);
  expect(last.text.length).toBe(4000);

  // Hidden main windows do not run requestAnimationFrame or report visible.
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    window.requestAnimationFrame = () => 0;
  });
  await dispatch(page, { type: "send", active: "chat-a", text: "Hidden run", token: "tok-hidden" });
  await waitForSnapshot(page, (item) => item.ack === "tok-hidden" && item.busy && item.running === 1);
  await expect.poll(() => runCount(page)).toBe(1);
  await page.evaluate(() => (window as unknown as TestWindow).__streamText("Live"));
  await waitForSnapshot(page, (item) => {
    const message = item.messages[item.messages.length - 1];
    return message?.role === "assistant" && message.text === "Live";
  });

  const before = await page.evaluate(() => (window as unknown as TestWindow).__desktopCalls);
  await page.evaluate(() => {
    const w = window as unknown as TestWindow;
    w.__holdSnapshots();
    w.__streamText(" one");
  });
  await expect.poll(() => page.evaluate(() => (window as unknown as TestWindow).__desktopCalls)).toBe(before + 1);
  await page.evaluate(() => {
    const w = window as unknown as TestWindow;
    w.__streamText(" two");
    w.__streamText(" three");
  });
  await page.waitForTimeout(120);
  expect(await page.evaluate(() => (window as unknown as TestWindow).__desktopCalls)).toBe(before + 1);
  await page.evaluate(() => (window as unknown as TestWindow).__releaseSnapshots());
  await waitForSnapshot(page, (item) => {
    const message = item.messages[item.messages.length - 1];
    return message?.role === "assistant" && message.text === "Live one two three";
  });
  await expect.poll(() => page.evaluate(() => (window as unknown as TestWindow).__desktopCalls)).toBe(before + 2);

  await page.evaluate(() => (window as unknown as TestWindow).__finishTurn({
    sessionId: "s1", text: "Final answer", notice: null, memoryChanged: false,
  }));
  await waitForSnapshot(page, (item) => item.completion === 1 && item.running === 0 && !item.busy);
  const done = await latest(page);
  expect(done.messages.slice(-2)).toEqual([
    { role: "user", text: "Hidden run" },
    { role: "assistant", text: "Final answer" },
  ]);
});

test("Edge chat imports pasted images without consuming the main draft", async ({ page }) => {
  await openDesktop(page);
  await waitForSnapshot(page, (item) => item.active === "chat-a" && !item.blocked);
  const editor = page.getByRole("textbox", { name: "Message" });
  await editor.fill("Unsent draft");
  const image = { name: "Paste.png", mime: "image/png",
    base64: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aC7sAAAAASUVORK5CYII=" };
  const action = { type: "send", active: "chat-a", text: "" };
  await dispatch(page, { ...action, token: "bad", images: [{ ...image, mime: "text/plain" }] });
  await waitForSnapshot(page, (item) => item.ack === "bad" && Boolean(item.imageError));
  expect(await runCount(page)).toBe(0);
  await dispatch(page, { ...action, token: "good", images: [image] });
  const snapshot = await waitForSnapshot(page, (item) => item.ack === "good" && item.busy);
  expect(snapshot.imageError).toBeUndefined();
  expect(snapshot.messages.at(-1)?.text).toContain("Paste.png");
  expect(JSON.stringify(snapshot)).not.toContain(image.base64);
  await expect.poll(() => runCount(page)).toBe(1);
  expect(await page.evaluate(() => (window as unknown as TestWindow).__runs[0])).toMatchObject({
    imageConsent: true, attachmentIds: ["1".padStart(32, "0")],
  });
  await expect(editor).toHaveValue("Unsent draft");
});

test("an image import cannot follow the user into another Edge chat", async ({ page }) => {
  await openDesktop(page);
  await waitForSnapshot(page, (item) => item.active === "chat-a" && !item.blocked);
  await page.evaluate(() => {
    const w = window as unknown as TestWindow & { __TAURI_INTERNALS__: { invoke: (cmd: string, args: unknown) => Promise<unknown> } };
    const original = w.__TAURI_INTERNALS__.invoke;
    w.__TAURI_INTERNALS__.invoke = async (cmd, args) => {
      if (cmd === "store_attachment") w.__dispatchDesktopAction({ type: "switch", id: "chat-b" });
      return original(cmd, args);
    };
  });
  await dispatch(page, { type: "send", active: "chat-a", text: "private", token: "stale-image",
    images: [{ name: "screen.png", mime: "image/png", base64: "iVBORw0KGgo=" }] });
  await waitForSnapshot(page, (item) => item.active === "chat-b" && item.ack === "stale-image" && !!item.imageError);
  expect(await runCount(page)).toBe(0);
});

test("panel sends protect drafts and attachments, reject stale chats, and create chats without consuming new-chat drafts", async ({ page }) => {
  await openDesktop(page);
  await waitForSnapshot(page, (item) => item.active === "chat-a" && item.blocked === "");
  const editor = page.getByRole("textbox", { name: "Message" });
  await editor.fill("Keep my draft");
  await page.getByLabel("Attach documents or images").setInputFiles({
    name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("Attachment body"),
  });
  await expect(page.getByText(/notes\.txt · Ready/)).toBeVisible();

  await dispatch(page, { type: "send", active: "chat-a", text: "From panel", token: "token-1" });
  await waitForSnapshot(page, (item) => item.ack === "token-1" && item.busy && item.running === 1);
  await expect.poll(() => runCount(page)).toBe(1);
  await expect(editor).toHaveValue("Keep my draft");
  await expect(page.getByText(/notes\.txt · Ready/)).toBeVisible();
  await expect(page.getByText("From panel", { exact: true })).toBeVisible();

  await dispatch(page, { type: "send", active: "chat-a", text: "While busy", token: "token-busy" });
  await page.waitForTimeout(80);
  expect(await runCount(page)).toBe(1);
  expect((await latest(page)).ack).toBe("token-1");

  await page.evaluate(() => (window as unknown as TestWindow).__streamText("Hello"));
  await page.evaluate(() => (window as unknown as TestWindow).__finishTurn({
    sessionId: "s1", text: "Hello", notice: null, memoryChanged: false,
  }));
  await waitForSnapshot(page, (item) => item.completion === 1 && !item.busy && item.running === 0);
  await expect(editor).toHaveValue("Keep my draft");
  await expect(page.getByText(/notes\.txt · Ready/)).toBeVisible();
  const savedAfterA = await page.evaluate(() => (window as unknown as TestWindow).__savedWorkspace!);
  expect(savedAfterA.drafts["chat-a"]).toBe("Keep my draft");
  expect(savedAfterA.draftAttachments["chat-a"]).toHaveLength(1);
  expect(savedAfterA.chats.find((chat: any) => chat.id === "chat-a").messages.map((message: any) => message.text))
    .toEqual(expect.arrayContaining(["From panel", "Hello"]));

  await page.getByRole("button", { name: "Quarterly plan", exact: true }).click();
  await waitForSnapshot(page, (item) => item.active === "chat-b" && item.title === "Quarterly plan");
  await editor.fill("Draft for B");
  await dispatch(page, { type: "send", active: "chat-a", text: "Stale message", token: "stale-token" });
  await page.waitForTimeout(100);
  expect(await runCount(page)).toBe(1);
  expect((await latest(page)).ack).toBe("token-1");
  await expect(page.getByText("Stale message")).toHaveCount(0);
  expect((await latest(page)).messages.some((message) => message.text === "Stale message")).toBe(false);

  await dispatch(page, { type: "send", active: "chat-b", text: "Fresh panel", token: "token-2" });
  await waitForSnapshot(page, (item) => item.ack === "token-2" && item.busy && item.running === 1);
  await expect.poll(() => runCount(page)).toBe(2);
  await page.evaluate(() => (window as unknown as TestWindow).__finishTurn({
    sessionId: null, text: "Fresh reply", notice: null, memoryChanged: false,
  }));
  await waitForSnapshot(page, (item) => item.completion === 2 && !item.busy);
  await expect(editor).toHaveValue("Draft for B");
  const savedAfterB = await page.evaluate(() => (window as unknown as TestWindow).__savedWorkspace!);
  expect(savedAfterB.drafts["chat-b"]).toBe("Draft for B");

  await page.locator(".sidebar-action.primary").click();
  await waitForSnapshot(page, (item) => item.active === "" && item.title === "New chat");
  await editor.fill("New chat draft");
  await page.getByLabel("Attach documents or images").setInputFiles({
    name: "new.txt", mimeType: "text/plain", buffer: Buffer.from("New draft attachment"),
  });
  await expect(page.getByText(/new\.txt · Ready/)).toBeVisible();
  await dispatch(page, { type: "send", active: "", text: "Panel new chat", token: "token-3" });
  await waitForSnapshot(page, (item) => item.ack === "token-3" && item.active !== "" && item.title === "Panel new chat");
  await expect.poll(() => runCount(page)).toBe(3);
  await page.evaluate(() => (window as unknown as TestWindow).__finishTurn({
    sessionId: "s3", text: "Panel reply", notice: null, memoryChanged: false,
  }));
  await waitForSnapshot(page, (item) => item.completion === 3 && !item.busy);
  const savedAfterNew = await page.evaluate(() => (window as unknown as TestWindow).__savedWorkspace!);
  expect(savedAfterNew.drafts["new:research"]).toBe("New chat draft");
  expect(savedAfterNew.draftAttachments["new:research"]).toHaveLength(1);
  const created = savedAfterNew.chats.find((chat: any) => chat.title === "Panel new chat");
  expect(created.messages.map((message: any) => message.text)).toEqual(expect.arrayContaining(["Panel new chat", "Panel reply"]));
  expect(savedAfterNew.drafts[created.id]).toBeUndefined();
  expect(savedAfterNew.draftAttachments[created.id]).toBeUndefined();
  await page.locator(".sidebar-action.primary").click();
  await expect(editor).toHaveValue("New chat draft");
  await expect(page.getByText(/new\.txt · Ready/)).toBeVisible();
});

test("stop and new intents work, stale intents are ignored, and completion counts only successful saved turns", async ({ page }) => {
  await openDesktop(page);
  await waitForSnapshot(page, (item) => item.active === "chat-a" && item.blocked === "");

  await page.evaluate(() => {
    const w = window as unknown as TestWindow;
    w.__dispatchDesktopAction(null);
    w.__dispatchDesktopAction({});
    w.__dispatchDesktopAction({ type: "send", active: 3, text: "bad", token: "bad" });
    w.__dispatchDesktopAction({ type: "stop" });
    w.__dispatchDesktopAction({ type: "open" });
  });
  await page.waitForTimeout(60);
  expect((await latest(page)).ack).toBe("");
  expect(await runCount(page)).toBe(0);

  await dispatch(page, { type: "send", active: "chat-a", text: "Notice run", token: "t1" });
  await waitForSnapshot(page, (item) => item.ack === "t1" && item.busy);
  await expect.poll(() => runCount(page)).toBe(1);
  await page.evaluate(() => (window as unknown as TestWindow).__finishTurn({
    sessionId: null, text: "", notice: "Provider failed", memoryChanged: false,
  }));
  await waitForSnapshot(page, (item) => !item.busy && item.running === 0);
  await page.waitForTimeout(60);
  let snapshot = await latest(page);
  expect(snapshot.completion).toBe(0);
  expect(snapshot.messages[snapshot.messages.length - 1]).toEqual({ role: "notice", text: "Provider failed" });

  await dispatch(page, { type: "send", active: "chat-a", text: "Stop run", token: "t2" });
  await waitForSnapshot(page, (item) => item.ack === "t2" && item.busy);
  await expect.poll(() => runCount(page)).toBe(2);
  await dispatch(page, { type: "stop", active: "chat-b" });
  await page.waitForTimeout(80);
  expect(await stops(page)).toEqual([]);
  await dispatch(page, { type: "stop", active: "chat-a" });
  await expect.poll(() => stops(page)).toEqual(["chat-a"]);
  await page.evaluate(() => (window as unknown as TestWindow).__finishTurn({
    sessionId: null, text: "Partial", notice: "Response stopped.", memoryChanged: false,
  }));
  await waitForSnapshot(page, (item) => !item.busy && item.running === 0);
  await page.waitForTimeout(60);
  snapshot = await latest(page);
  expect(snapshot.completion).toBe(0);
  expect(snapshot.messages.slice(-2)).toEqual([
    { role: "assistant", text: "Partial" },
    { role: "notice", text: "Response stopped." },
  ]);

  await dispatch(page, { type: "send", active: "chat-a", text: "Unsaved run", token: "t3" });
  await waitForSnapshot(page, (item) => item.ack === "t3" && item.busy);
  await expect.poll(() => runCount(page)).toBe(3);
  await page.evaluate(() => (window as unknown as TestWindow).__setFailSave(true));
  await page.evaluate(() => (window as unknown as TestWindow).__finishTurn({
    sessionId: null, text: "Unsaved reply", notice: null, memoryChanged: false,
  }));
  await waitForSnapshot(page, (item) => !item.busy && item.running === 0);
  await page.waitForTimeout(80);
  expect((await latest(page)).completion).toBe(0);
  await page.evaluate(() => (window as unknown as TestWindow).__setFailSave(false));

  await dispatch(page, { type: "send", active: "chat-a", text: "Background run", token: "t4" });
  await waitForSnapshot(page, (item) => item.ack === "t4" && item.busy && item.running === 1);
  await expect.poll(() => runCount(page)).toBe(4);
  await page.getByRole("button", { name: "Quarterly plan", exact: true }).click();
  await waitForSnapshot(page, (item) => item.active === "chat-b" && item.running === 1 && !item.busy && item.blocked === "");
  await page.evaluate(() => (window as unknown as TestWindow).__finishTurn({
    sessionId: "s4", text: "Background reply", notice: null, memoryChanged: false,
  }));
  await waitForSnapshot(page, (item) => item.completion === 1 && item.running === 0 && !item.busy);
  expect((await latest(page)).messages[(await latest(page)).messages.length - 1]).toEqual({ role: "assistant", text: "Saved reply B" });

  await dispatch(page, { type: "new" });
  await waitForSnapshot(page, (item) => item.active === "" && item.title === "New chat");
  await expect(page.getByRole("heading", { name: "How can I help you today?" })).toBeVisible();
});

test("edge chat switches conversations during a reply and keeps drafts and streams separate", async ({ page }) => {
  await openDesktop(page);
  await waitForSnapshot(page, s => s.active === "chat-a" && !s.blocked);
  const menu = async () => (await snapshots(page)).reverse().find(s => s.chats)?.chats;
  expect(await menu()).toEqual([
    { id: "chat-a", title: "Moon phases", project: "", provider: "codex", running: false },
    { id: "chat-b", title: "Quarterly plan", project: "Research", provider: "codex", running: false },
  ]);
  const editor = page.getByRole("textbox", { name: "Message" });
  await editor.fill("Unsent A");
  await dispatch(page, { type: "send", active: "chat-a", text: "Explain", token: "a" });
  await expect.poll(() => runCount(page)).toBe(1);
  await expect.poll(async () => (await menu())?.[0].running).toBe(true);
  await dispatch(page, { type: "switch", id: "chat-b" });
  await waitForSnapshot(page, s => s.active === "chat-b" && !s.busy && s.running === 1);
  await editor.fill("Unsent B");
  await page.evaluate(() => (window as unknown as TestWindow).__streamText("Lunar cycle"));
  await dispatch(page, { type: "switch", id: "deleted" });
  await expect(editor).toHaveValue("Unsent B");
  expect((await latest(page)).messages).toEqual([{ role: "assistant", text: "Saved reply B" }]);
  await dispatch(page, { type: "switch", id: "chat-a" });
  const restored = await waitForSnapshot(page, s => s.active === "chat-a" && s.busy);
  expect(restored.messages.at(-1)?.text).toBe("Lunar cycle");
  await expect(editor).toHaveValue("Unsent A");
  await page.evaluate(() => (window as unknown as TestWindow).__finishTurn({
    sessionId: null, text: "Lunar cycle", notice: null, memoryChanged: false,
  }));
  await waitForSnapshot(page, s => s.completion === 1);
  expect((await menu())?.[0].running).toBe(false);
  expect(await stops(page)).toEqual([]);
});

test("the switcher distinguishes duplicate titles by project and subproject", async ({ page }) => {
  const chat = { title: "Notes", provider: "codex", model: null, sessionId: null, workingDirectory: null };
  await openDesktop(page, { workspace: {
    folders: [
      { id: "p", name: "Studio", parentId: null, icon: "book" },
      { id: "s", name: "Design", parentId: "p", icon: "book" },
    ],
    drafts: {}, paths: {}, defaultProvider: "codex",
    connections: { codex: { model: null, models: [{ id: "test", name: "Test model" }] } },
    view: { chatId: "one", folderId: null, provider: "codex", collapsedFolders: ["p"] },
    chats: [
      { ...chat, id: "one", folderId: null, messages: [{ role: "user", text: "Personal" }] },
      { ...chat, id: "two", folderId: "s", messages: [{ role: "user", text: "Design brief" }] },
    ],
  } });
  await waitForSnapshot(page, s => s.active === "one");
  const items = (await snapshots(page)).reverse().find(s => s.chats)?.chats;
  expect(items?.map(({ title, project }) => [title, project])).toEqual([
    ["Notes", ""], ["Notes", "Studio / Design"],
  ]);
  await dispatch(page, { type: "switch", id: "two" });
  const selected = await waitForSnapshot(page, s => s.active === "two");
  expect(selected.messages).toEqual([{ role: "user", text: "Design brief" }]);
});

test("edge replies preserve complete widgets and regular code during and after streaming", async ({ page }) => {
  await openDesktop(page);
  await waitForSnapshot(page, s => s.active === "chat-a" && !s.blocked);
  await dispatch(page, { type: "send", active: "chat-a", text: "Compare fruit", token: "fruit" });
  await expect.poll(() => runCount(page)).toBe(1);
  const surface = JSON.stringify([
    { version: "1.0", createSurface: { surfaceId: "fruit", catalogId: "urn:tnia:a2ui:chat:1" } },
    { version: "1.0", updateComponents: { surfaceId: "fruit", components: [
      { id: "root", component: "PieChart", title: "Fruit", points: [
        { label: "Apple", value: 10 }, { label: "Banana", value: 8 },
      ] },
    ] } },
  ]);
  const start = "Apple leads.\n```a2ui\n" + surface;
  await page.evaluate(text => (window as unknown as TestWindow).__streamText(text), start);
  const pending = await waitForSnapshot(page, s => Boolean(s.messages.at(-1)?.text.includes("Preparing interactive preview")));
  expect(pending.messages.at(-1)?.text).not.toContain("createSurface");
  const text = start + '\n```\nExample:\n```json\n{"keep":true}\n```';
  await page.evaluate(text => (window as unknown as TestWindow).__finishTurn({
    sessionId: null, text, notice: null, memoryChanged: false,
  }), text);
  const result = await waitForSnapshot(page, s => s.completion === 1);
  expect(result.messages.at(-1)?.text).toBe(text);
  await expect(page.locator(".a2ui-chart")).toBeVisible();
});

test("blocked snapshots explain why panel sends are unavailable", async ({ page }) => {
  await openDesktop(page, { connected: false });
  const snapshot = await waitForSnapshot(page, (item) => item.active === "chat-a" && item.blocked !== "");
  expect(snapshot.blocked).toBe("Connect a provider to send.");
  await dispatch(page, { type: "send", active: "chat-a", text: "Blocked", token: "blocked-token" });
  await page.waitForTimeout(100);
  expect(await runCount(page)).toBe(0);
  expect((await latest(page)).ack).toBe("");
});

test("Quake Chat switches providers into a new chat and selects its model", async ({ page }) => {
  await openDesktop(page, { workspace: {
    folders: [], drafts: {}, paths: {}, defaultProvider: "codex",
    view: { chatId: "chat-a", provider: "codex", folderId: null },
    connections: {
      codex: { model: null, models: [{ id: "original", name: "Original" }] },
      opencode: { model: null, models: [{ id: "test", name: "Test model" }] },
    },
    chats: [{ id: "chat-a", title: "Earlier", folderId: null, workingDirectory: null, provider: "codex",
      model: null, sessionId: null, messages: [{ role: "user", text: "Existing question" }] }],
  } });
  await waitForSnapshot(page, s => s.active === "chat-a" && !s.blocked);
  await dispatch(page, { type: "provider", provider: "codex", active: "chat-a", id: "opencode" });
  await waitForSnapshot(page, s => !s.active && s.provider === "opencode");
  await dispatch(page, { type: "model", provider: "opencode", active: "", id: "test" });
  await waitForSnapshot(page, s => s.pickers?.model === "test");
  await dispatch(page, { type: "send", active: "", token: "quake-test", text: "Hello" });
  await expect.poll(() => runCount(page)).toBe(1);
  expect(await page.evaluate(() => (window as unknown as TestWindow).__runs[0])).toMatchObject({ provider: "opencode", model: "test" });
  await expect(page.getByText("Earlier", { exact: true }).first()).toBeVisible();
});

test("Quake Chat records, restores and resets its global shortcut independently of Edge chat", async ({ page }) => {
  await openDesktop(page);
  const binding = () => page.evaluate(() => JSON.parse(sessionStorage.getItem("registeredShortcut") || "null"));
  await expect.poll(binding).toEqual({ key: 50, modifiers: 4096 });
  const open = async () => {
    await page.getByRole("button", { name: "Settings", exact: true }).click();
    await page.getByRole("tab", { name: "Desktop" }).click();
  };
  await open();
  const button = page.getByRole("button", { name: "Change Quake Chat shortcut" });
  await button.click();
  await button.press("a");
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await button.press("Escape");
  await expect(button).toHaveText("Ctrl + `");
  await button.click();
  await button.press("Control+Shift+KeyJ");
  await expect(button).toHaveText("Ctrl + Shift + J");
  await expect.poll(binding).toEqual({ key: 38, modifiers: 4608 });
  await button.click();
  await button.press("Control+KeyC");
  await expect(page.getByText(/Shortcut unavailable/)).toBeVisible();
  await expect(button).toHaveText("Ctrl + Shift + J");
  await page.getByRole("switch", { name: "Edge chat" }).click();
  await waitForSnapshot(page, item => !item.dock && item.messages.length > 0);
  const toggle = page.getByRole("switch", { name: "Quake Chat" });
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await expect.poll(binding).toEqual({ key: 38, modifiers: 0 });
  await waitForSnapshot(page, item => !item.dock && !item.messages.length);
  await page.evaluate(() => sessionStorage.removeItem("registeredShortcut"));
  await page.reload();
  await expect.poll(binding).toEqual({ key: 38, modifiers: 0 });
  await open();
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await expect.poll(binding).toEqual({ key: 38, modifiers: 4608 });
  await page.getByRole("button", { name: "Reset", exact: true }).click();
  await expect.poll(binding).toEqual({ key: 50, modifiers: 4096 });
});

test("desktop settings default on, update snapshots, and persist locally", async ({ page }) => {
  await openDesktop(page);
  await waitForSnapshot(page, (item) => item.active === "chat-a" && item.blocked === "");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const settings = page.locator("dialog.settings-dialog");
  await settings.getByRole("tab", { name: "Desktop" }).click();
  const dialog = page.getByRole("dialog", { name: "Desktop" });
  const edge = dialog.getByRole("switch", { name: "Edge chat" });
  const notch = dialog.getByRole("switch", { name: "Notch status" });
  const chime = dialog.getByRole("switch", { name: "Completion chime" });
  const side = dialog.getByRole("group", { name: "Edge chat side" });
  const left = side.getByRole("button", { name: "Left" });
  const right = side.getByRole("button", { name: "Right" });
  await expect(edge).toBeChecked();
  await expect(notch).toBeChecked();
  await expect(chime).toBeChecked();
  await expect(left).toHaveAttribute("aria-pressed", "false");
  await expect(right).toHaveAttribute("aria-pressed", "true");
  expect(await latest(page)).toMatchObject({ dock: true, dockSide: "right", notch: true, chime: true });

  await left.click();
  await waitForSnapshot(page, (item) => item.dockSide === "left" && item.dock);
  await expect(left).toHaveAttribute("aria-pressed", "true");
  await expect(right).toHaveAttribute("aria-pressed", "false");
  await expect(dialog.getByText(/on the left edge/)).toBeVisible();

  await edge.click();
  await notch.click();
  await chime.click();
  await waitForSnapshot(page, (item) => !item.dock && item.dockSide === "left" && !item.notch && !item.chime);
  await notch.click();
  await waitForSnapshot(page, (item) => !item.dock && item.dockSide === "left" && item.notch && !item.chime);
  await expect(edge).not.toBeChecked();
  await expect(notch).toBeChecked();
  await expect(chime).not.toBeChecked();
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("tnia.desktop.v1") ?? "null"));
  expect(stored).toEqual({ dock: false, dockSide: "left", notch: true, chime: false });

  await settings.getByRole("tab", { name: "Appearance" }).click();
  await settings.getByRole("button", { name: "Rose" }).click();
  await waitForSnapshot(page, (item) => item.accent === "#f43f5e");

  await page.reload();
  await expect(page.locator(".composer")).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as unknown as TestWindow).__desktopListenerReady)).toBe(true);
  await waitForSnapshot(page, (item) => item.active === "chat-a" && item.blocked === "");
  expect(await latest(page)).toMatchObject({ dock: false, dockSide: "left", notch: true, chime: false });
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.locator("dialog.settings-dialog").getByRole("tab", { name: "Desktop" }).click();
  const reloaded = page.getByRole("dialog", { name: "Desktop" });
  await expect(reloaded.getByRole("switch", { name: "Edge chat" })).not.toBeChecked();
  await expect(reloaded.getByRole("switch", { name: "Notch status" })).toBeChecked();
  await expect(reloaded.getByRole("switch", { name: "Completion chime" })).not.toBeChecked();
  const reloadedSide = reloaded.getByRole("group", { name: "Edge chat side" });
  await expect(reloadedSide.getByRole("button", { name: "Left" })).toHaveAttribute("aria-pressed", "true");
  await expect(reloadedSide.getByRole("button", { name: "Right" })).toHaveAttribute("aria-pressed", "false");
  await reloadedSide.getByRole("button", { name: "Right" }).click();
  await waitForSnapshot(page, (item) => item.dockSide === "right");
});

test("invalid stored edge chat side falls back to right", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("tnia.desktop.v1", JSON.stringify({ dock: true, dockSide: "center", notch: true, chime: true }));
  });
  await openDesktop(page);
  await waitForSnapshot(page, (item) => item.active === "chat-a" && item.blocked === "");
  expect((await latest(page)).dockSide).toBe("right");
});

test("edge snapshots preserve complete widgets, bound streams, and summarize artifacts", async ({ page }) => {
  const bigSurface = JSON.stringify([
    { version: "1.0", createSurface: { surfaceId: "big", catalogId: "urn:tnia:a2ui:chat:1" } },
    { version: "1.0", updateComponents: { surfaceId: "big", components: [
      { id: "root", component: "BarChart", title: `Big chart ${"x".repeat(5000)}`, points: [
        { label: "A", value: 1 },
      ] },
    ] } },
  ]);
  const bigWidget = `Intro\n\`\`\`a2ui\n${bigSurface}\n\`\`\`\nOutro`;
  expect(bigWidget.length).toBeGreaterThan(4000);
  const artifact = JSON.stringify({
    version: 1, kind: "html", title: "Launch page", source: `<p>${"a".repeat(6000)}</p>`,
  });
  const streamed = `\`\`\`a2ui\n{"pad":"${"y".repeat(6000)}`;
  const invalid = `\`\`\`a2ui\n{"bad":"${"z".repeat(6000)}"}\n\`\`\``;
  await openDesktop(page, { workspace: {
    folders: [], drafts: {}, paths: {},
    connections: { codex: { model: null, models: [{ id: "test", name: "Test model" }] } },
    defaultProvider: "codex",
    view: {
      chatId: "chat-a", folderId: null, collapsedFolders: [], provider: "codex",
      sidebar: true, accent: "blue", theme: "dark", autoMemory: true, responseStyle: "default",
    },
    chats: [{
      id: "chat-a", title: "Bounded widgets", folderId: null, workingDirectory: null, provider: "codex",
      model: null, sessionId: null,
      messages: [
        { role: "user", text: "Show a big chart" },
        { role: "assistant", text: bigWidget },
        { role: "user", text: "Make a site" },
        { role: "assistant", text: `Before\n\`\`\`tnia-artifact\n${artifact}\n\`\`\`\nAfter` },
        { role: "user", text: "Long plain" },
        { role: "assistant", text: "z".repeat(9000) },
        { role: "user", text: "Incomplete" },
        { role: "assistant", text: streamed },
        { role: "user", text: "Invalid" },
        { role: "assistant", text: invalid },
      ],
    }],
  } });
  const snapshot = await waitForSnapshot(page, (item) => item.active === "chat-a" && item.blocked === "");
  const assistants = snapshot.messages.filter((message) => message.role === "assistant").map((message) => message.text);
  expect(assistants).toContain(bigWidget);
  expect(assistants.find((text) => text.startsWith("Before\n"))).toBe("Before\n**Launch page** · Open in Wing\nAfter");
  expect(assistants.join("\n")).not.toContain("aaaa");
  expect(assistants.find((text) => text.startsWith("zzz"))?.length).toBe(4000);
  expect(assistants.find((text) => text.startsWith("```a2ui\n{\"pad\""))?.length).toBe(4000);
  expect(assistants.at(-1)).toBe("Preview unavailable.");
  expect(snapshot.messages.reduce((total, message) => total + message.text.length, 0)).toBeLessThanOrEqual(24000);
});

test("edge panel renders actual A2UI charts, sliders, streaming states, and artifacts", async ({ page }) => {
  await page.goto("about:blank");
  await page.evaluate(() => {
    const testWindow = window as unknown as {
      __heights: number[];
      __actions: unknown[];
      webkit: unknown;
    };
    testWindow.__heights = [];
    testWindow.__actions = [];
    testWindow.webkit = { messageHandlers: {
      replyHeight: { postMessage(height: number) { testWindow.__heights.push(height); } },
      wingAction: { postMessage(action: unknown) { testWindow.__actions.push(action); } },
    } };
  });
  await page.addStyleTag({ path: "src-tauri/panel/panel.css" });
  await page.addScriptTag({ path: "src-tauri/panel/panel.js" });

  const surface = JSON.stringify([
    { version: "1.0", createSurface: { surfaceId: "fruit", catalogId: "urn:tnia:a2ui:chat:1", dataModel: { budget: 10000 } } },
    { version: "1.0", updateComponents: { surfaceId: "fruit", components: [
      { id: "root", component: "Column", children: ["bars", "budget", "result"] },
      { id: "bars", component: "BarChart", title: "Monthly costs", points: [
        { label: "Rent", value: 2400 }, { label: "Food", value: 650 }, { label: "Travel", value: 12500 },
      ] },
      { id: "budget", component: "Slider", label: "Budget", min: 0, max: 20000, step: 500, value: { "@path": "/budget" } },
      { id: "result", component: "Text", text: { "@call": "formatNumber", args: {
        value: { "@path": "/budget" }, label: "Budget",
      } } },
    ] } },
  ]);
  const message = `Costs:\n\`\`\`a2ui\n${surface}\n\`\`\``;
  await page.evaluate((text) => {
    (window as unknown as { renderReply(text: string, streaming: boolean): void }).renderReply(text, false);
  }, message);
  await expect(page.locator(".a2ui-surface")).toBeVisible();
  await expect(page.locator(".a2ui-chart")).toBeVisible();
  await expect(page.getByText("12,500", { exact: true })).toBeVisible();
  await expect(page.getByText("Budget: 10,000", { exact: true })).toBeVisible();
  await page.getByRole("slider", { name: "Budget" }).press("ArrowRight");
  await expect(page.getByText("Budget: 10,500", { exact: true })).toBeVisible();
  await expect.poll(async () => page.evaluate(() => {
    const heights = (window as unknown as { __heights: number[] }).__heights;
    return heights.some((height) => height > 0);
  })).toBe(true);

  await page.evaluate((text) => {
    (window as unknown as { renderReply(text: string, streaming: boolean): void }).renderReply(text, true);
  }, `Drafting.\n\`\`\`a2ui\n${surface}`);
  await expect(page.locator(".a2ui-pending")).toContainText("Preparing interactive preview…");
  await expect(page.locator(".a2ui-chart")).toHaveCount(0);
  await expect(page.locator("body")).not.toContainText("createSurface");
  await page.evaluate((text) => {
    (window as unknown as { renderReply(text: string, streaming: boolean): void }).renderReply(text, false);
  }, message);
  await expect(page.locator(".a2ui-chart")).toBeVisible();

  const offer = JSON.stringify({ version: 1, kind: "html", title: "Reading room", source: "<h1>Hello</h1>" });
  await page.evaluate((text) => {
    (window as unknown as { renderReply(text: string, streaming: boolean): void }).renderReply(text, false);
  }, `Here it is.\n\`\`\`tnia-artifact\n${offer}\n\`\`\``);
  const card = page.getByRole("button", { name: /Reading room/ });
  await expect(card).toContainText("Open HTML artifact");
  await card.click();
  expect(await page.evaluate(() => (window as unknown as { __actions: unknown[] }).__actions)).toEqual([{ type: "open" }]);
  await expect(page.locator("body")).not.toContainText("<h1>Hello</h1>");
});
