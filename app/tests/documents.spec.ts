import { expect, test, type Page } from "@playwright/test";
import { Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun } from "docx";
import { TextWriter, Uint8ArrayReader, Uint8ArrayWriter, ZipReader, ZipWriter } from "@zip.js/zip.js/index-native.js";
import { mkdir, writeFile } from "node:fs/promises";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import type { PdfPage } from "../src/documents/pdfModel";
import type { ArtifactOrigin, DocumentContent, LocalDocument, RecoveryDraft } from "../src/documents/types";

const offer = [
  "Here is your page.",
  "",
  "```tnia-artifact",
  JSON.stringify({ version: 1, kind: "html", title: "Launch page", source: "<h1>Offer body</h1>" }),
  "```",
  "",
  "```tnia-artifact",
  JSON.stringify({ version: 1, kind: "html", title: "Invalid offer", source: "<h1>Bad</h1>", path: "/unused" }),
  "```",
].join("\n");

const draftOffer = (kind: "html" | "word") => "```tnia-artifact\n" + JSON.stringify({
  version: 1, kind, title: kind === "html" ? "Untitled HTML" : "Untitled Word document",
  source: kind === "html" ? "<h1>Untitled HTML</h1>\n<p>Start writing here.</p>\n" : "<p></p>",
}) + "\n```";

async function createChatArtifact(page: Page) {
  await page.getByRole("textbox", { name: "Message" }).fill("Create my design");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByText("Preparing artifact…").first()).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("finish-turn")));
  await page.getByRole("button", { name: /Open HTML artifact|Open Word draft/ }).click();
}

async function openWorkspace(page: Page, response = draftOffer("html"), connected = true, harness = false) {
  await page.addInitScript(({ response, connected }) => {
    if (window.top !== window) return;
    type FixtureDocument = LocalDocument & { origin?: ArtifactOrigin };
    type Args = {
      id: string; revision: number; title: string; content: DocumentContent; workspace: unknown;
      document: { id: string; title: string; content: DocumentContent; origin?: ArtifactOrigin };
      events: { id: number }; request: { prompt: string; attachmentIds?: string[]; imageConsent?: boolean };
      draftId: string;
      html: string;
      documentId: string; assetId: string; sourceId: string;
      draft: { id: string; draftId: string; baseRevision: number; title: string; content: DocumentContent; replaces?: string };
    };
    const callbacks = new Map<number, (value: unknown) => void>();
    let callbackId = 0;
    let failSave = false;
    let failStage = false;
    let stopped = false;
    let failWorkspace = false;
    let holdWorkspace = false;
    let holdUpload = false;
    let failCreate = false;
    window.addEventListener("fail-create", () => { failCreate = true; });
    window.addEventListener("fail-workspace-save", () => { failWorkspace = true; });
    window.addEventListener("recover-workspace-save", () => { failWorkspace = false; });
    window.addEventListener("hold-workspace-save", () => { holdWorkspace = true; });
    window.addEventListener("hold-upload", () => { holdUpload = true; });
    const initial = {
      folders: [], drafts: {}, paths: {},
      connections: { codex: { model: null, models: [{ id: "test", name: "Test" }] } },
      defaultProvider: "codex",
      view: { chatId: "chat", collapsedFolders: [], sidebar: true },
      chats: [{ id: "chat", title: "Test chat", folderId: null, workingDirectory: null, sessionId: null, provider: "codex", messages: [] }],
    };
    const readDocuments = (): Record<string, FixtureDocument> => JSON.parse(sessionStorage.getItem("fixture-documents") ?? "{}");
    function writeDocuments(documents: unknown) {
      sessionStorage.setItem("fixture-documents", JSON.stringify(documents));
    }
    const readDrafts = (): Record<string, Record<string, RecoveryDraft>> => JSON.parse(sessionStorage.getItem("fixture-drafts") ?? "{}");
    function writeDrafts(drafts: unknown) {
      sessionStorage.setItem("fixture-drafts", JSON.stringify(drafts));
    }
    window.addEventListener("fail-save", () => { failSave = true; });
    window.addEventListener("fail-stage", () => { failStage = true; });
    window.addEventListener("external-document-save", () => {
      const documents = readDocuments();
      const item = Object.values(documents)[0];
      item.summary.revision++;
      if (item.content.kind === "pdf") item.summary.title = "External PDF";
      else item.content = { kind: "html", source: "<p>External winner</p>" };
      writeDocuments(documents);
    });
    Object.assign(window, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        transformCallback(callback: (value: unknown) => void) {
          callbacks.set(++callbackId, callback);
          return callbackId;
        },
        unregisterCallback(id: number) { callbacks.delete(id); },
        async invoke(command: string, args: Args | ArrayBuffer, options?: { headers: Record<string, string> }) {
          const commands: string[] = JSON.parse(sessionStorage.getItem("fixture-commands") ?? "[]");
          commands.push(command);
          sessionStorage.setItem("fixture-commands", JSON.stringify(commands));
          const documents = readDocuments();
          const assets: Record<string, number[]> = JSON.parse(sessionStorage.getItem("fixture-assets") ?? "{}");
          if (command === "store_attachment" && args instanceof ArrayBuffer) {
            const length = new DataView(args).getUint32(0, true);
            const manifest: { name: string; format: string; text: string; warnings: string[] } = JSON.parse(new TextDecoder().decode(new Uint8Array(args, 4, length)));
            const bytes = [...new Uint8Array(args, 4 + length)];
            sessionStorage.setItem("fixture-upload", JSON.stringify({ ...manifest, bytes }));
            if (holdUpload) {
              holdUpload = false;
              await new Promise<void>((resolve) => window.addEventListener("release-upload", () => resolve(), { once: true }));
            }
            const id = crypto.randomUUID().replace(/-/g, "");
            const attachments = JSON.parse(sessionStorage.getItem("fixture-attachment-assets") ?? "{}");
            attachments[id] = bytes;
            sessionStorage.setItem("fixture-attachment-assets", JSON.stringify(attachments));
            return { id, name: manifest.name, kind: ["png", "jpeg"].includes(manifest.format) ? "image" : "document",
              mediaType: manifest.format === "png" ? "image/png" : manifest.format === "jpeg" ? "image/jpeg" : "text/plain",
              byteLength: bytes.length, textChars: Array.from(manifest.text).length, warnings: manifest.warnings };
          }
          if (command === "import_pdf_document" && args instanceof ArrayBuffer) {
            const length = new DataView(args).getUint32(0, true);
            const manifest: { id: string; title: string; pages: PdfPage[] } = JSON.parse(new TextDecoder().decode(new Uint8Array(args, 4, length)));
            const bytes = args.slice(4 + length);
            const sha256 = [...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))].map((b) => b.toString(16).padStart(2, "0")).join("");
            const created: FixtureDocument = { summary: { id: manifest.id, title: manifest.title, kind: "pdf", revision: 1 },
              content: { kind: "pdf", schemaVersion: 1, original: { assetId: manifest.id, sha256, byteLength: bytes.byteLength }, pages: manifest.pages } };
            assets[manifest.id] = [...new Uint8Array(bytes)];
            sessionStorage.setItem("fixture-assets", JSON.stringify(assets));
            documents[manifest.id] = created;
            writeDocuments(documents);
            return created;
          }
          if (command === "export_word_document" && args instanceof ArrayBuffer) {
            const id = options?.headers["tnia-document-id"];
            if (!id || documents[id]?.summary.revision !== Number(options?.headers["tnia-document-revision"])) {
              throw new Error("The export did not use the saved Word revision.");
            }
            sessionStorage.setItem("fixture-export", JSON.stringify([...new Uint8Array(args)]));
            return true;
          }
          if (args instanceof ArrayBuffer) throw new Error(`Unexpected binary IPC: ${command}`);
          const drafts = readDrafts();
          const withRecovery = (document: FixtureDocument) => {
            const versions = Object.values(drafts[document.summary.id] ?? {});
            return { ...document, recovery: versions[versions.length - 1] };
          };
          switch (command) {
            case "read_image_attachment": {
              if (sessionStorage.getItem("fixture-image-read-failure")) throw new Error("Image unavailable");
              const attachments = JSON.parse(sessionStorage.getItem("fixture-attachment-assets") ?? "{}");
              if (!attachments[args.id]) throw new Error("Missing image attachment");
              return Uint8Array.from(attachments[args.id]).buffer;
            }
            case "create_html_preview":
              sessionStorage.setItem(`fixture-preview:${args.id}`, args.html);
              return `http://127.0.0.1:14825/__fixture_preview/${args.id}`;
            case "discard_html_preview":
              sessionStorage.removeItem(`fixture-preview:${args.id}`);
              return null;
            case "read_pdf_original":
              return Uint8Array.from(assets[args.assetId]).buffer;
            case "copy_pdf_document": {
              const content = args.document.content;
              if (content.kind !== "pdf") throw new Error("Expected PDF copy");
              const copy: FixtureDocument = { summary: { id: args.document.id, title: args.document.title, kind: "pdf", revision: 1 },
                content: { ...content, original: { ...content.original, assetId: args.document.id } } };
              assets[args.document.id] = assets[content.original.assetId];
              sessionStorage.setItem("fixture-assets", JSON.stringify(assets));
              documents[args.document.id] = copy;
              writeDocuments(documents);
              return copy;
            }
            case "load_workspace":
              return JSON.parse(sessionStorage.getItem("fixture-workspace") ?? JSON.stringify({
                revision: 1, workspace: connected ? initial : {
                  ...initial, connections: {}, defaultProvider: null, chats: [], view: { ...initial.view, chatId: null },
                },
              }));
            case "save_workspace": {
              if (failWorkspace) throw new Error("Workspace SQLite unavailable");
              if (holdWorkspace) {
                holdWorkspace = false;
                sessionStorage.setItem("fixture-save-held", "true");
                await new Promise<void>((resolve) => window.addEventListener("release-workspace-save", () => resolve(), { once: true }));
              }
              const revision = args.revision + 1;
              sessionStorage.setItem("fixture-workspace", JSON.stringify({ revision, workspace: args.workspace }));
              return revision;
            }
            case "list_documents":
              return Object.values(documents).map((item) => item.summary).reverse();
            case "open_document":
              return withRecovery(documents[args.id]);
            case "create_document": {
              if (failCreate) { failCreate = false; throw new Error("Artifact SQLite unavailable"); }
              const { id, title, content, origin } = args.document;
              const previous = origin && Object.values(documents).find((item) =>
                JSON.stringify(item.origin) === JSON.stringify(origin));
              if (previous) return withRecovery(previous);
              const created = { summary: { id, title, kind: content.kind, revision: 1 }, content, origin };
              documents[id] = created;
              writeDocuments(documents);
              return created;
            }
            case "stage_document_draft": {
              if (failStage) {
                failStage = false;
                throw new Error("Draft backup unavailable");
              }
              const { id, draftId, replaces, ...draft } = args.draft;
              const versions = drafts[id] ??= {};
              versions[draftId] = { ...draft, id: draftId };
              if (replaces) delete versions[replaces];
              writeDrafts(drafts);
              return null;
            }
            case "discard_document_draft":
              if (drafts[args.id]) delete drafts[args.id][args.draftId];
              writeDrafts(drafts);
              return null;
            case "save_document": {
              if (failSave) {
                failSave = false;
                throw new Error("SQLite temporarily unavailable");
              }
              const item = documents[args.id];
              const recovery = drafts[args.id][args.draftId];
              if (item.summary.revision !== recovery.baseRevision) return { kind: "conflict", revision: item.summary.revision };
              item.content = recovery.content;
              item.summary.title = recovery.title;
              item.summary.revision++;
              writeDocuments(documents);
              delete drafts[args.id][args.draftId];
              writeDrafts(drafts);
              return { kind: "saved", revision: item.summary.revision };
            }
            case "run_turn": {
              stopped = false;
              sessionStorage.setItem("fixture-request", JSON.stringify(args.request));
              sessionStorage.setItem("fixture-saved-at-launch", sessionStorage.getItem("fixture-workspace") ?? "");
              sessionStorage.setItem("fixture-prompt", args.request.prompt);
              const callback = callbacks.get(Number(args.events.id));
              callback?.({ index: 0, message: { kind: "text", text: response } });
              await new Promise<void>((resolve) => window.addEventListener("finish-turn", () => resolve(), { once: true }));
              callback?.({ index: 1, end: true });
              return { sessionId: null, text: response, notice: stopped ? "Response stopped." : null };
            }
            case "stop_turn":
              stopped = true;
              return null;
            default:
              throw new Error(`Unexpected IPC: ${command}`);
          }
        },
      },
    });
  }, { response, connected });
  await page.route("**/__fixture_preview/*", async (route) => {
    const id = new URL(route.request().url()).pathname.split("/").pop() ?? "";
    const html = await page.evaluate((id) => sessionStorage.getItem(`fixture-preview:${id}`), id);
    await route.fulfill({ contentType: "text/html", body: html ?? "Expired", headers: {
      "content-security-policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-src 'none'; connect-src 'none'; img-src 'none'; font-src 'none'; object-src 'none'",
    } });
  });
  await page.goto(harness ? "http://127.0.0.1:14826/" : "/");
  await expect(page.getByRole("button", { name: harness ? "Reader fixture" : "New chat", exact: true })).toBeEnabled();
}

test("creates, renames, previews and reopens an editable local HTML document", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openWorkspace(page);
  const outbound: string[] = [];
  await page.route("https://tnia-preview-probe.invalid/**", (route) => {
    outbound.push(route.request().url());
    return route.abort();
  });
  await createChatArtifact(page);
  const title = page.getByRole("textbox", { name: "Document title" });
  await title.fill("Release notes");
  await title.press("Enter");
  const source = page.getByRole("textbox", { name: "HTML source" });
  const code = '<h1 style="text-align: center">Hello &amp; goodbye</h1><p>Static text</p>'
    + '<script>document.body.textContent = "Script ran";</script>'
    + '<img src="https://tnia-preview-probe.invalid/image"><a href="https://tnia-preview-probe.invalid/">Link text</a>';
  await source.fill(code);
  await expect(page.locator(".sidebar").getByText("Release notes", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("log")).toBeVisible();

  await page.getByRole("tab", { name: "Code" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByRole("tab", { name: "Preview" })).toBeFocused();
  const frame = page.locator('iframe[title="HTML preview"]');
  await expect(frame).toHaveAttribute("sandbox", "");
  const preview = page.frameLocator('iframe[title="HTML preview"]');
  const heading = preview.getByRole("heading", { name: "Hello & goodbye" });
  await expect(heading).toBeVisible();
  await expect(heading).toHaveCSS("text-align", "center");
  await expect(preview.getByText("Link text")).toBeVisible();
  await expect(preview.locator("a[href], img, script")).toHaveCount(0);
  expect(outbound).toEqual([]);
  await expect(page.getByText("Saved on this Mac")).toBeVisible();

  await page.setViewportSize({ width: 720, height: 520 });
  await expect(page.getByRole("log")).toBeHidden();
  await page.getByRole("button", { name: "Back to chat" }).click();
  await expect(page.getByRole("log")).toBeVisible();
  await expect(page.getByRole("button", { name: "Untitled HTML Open HTML artifact" })).toBeFocused();
  await page.reload();
  await page.getByRole("button", { name: "Untitled HTML Open HTML artifact" }).click();
  await expect(source).toHaveValue(code);
});

test("resizes real pane bounds with pointer capture and keyboard, persists preference and fits narrow mode", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openWorkspace(page);
  await createChatArtifact(page);
  const divider = page.getByRole("separator", { name: "Resize document pane" });
  const pane = page.getByRole("complementary", { name: "Document pane" });
  await divider.focus();
  await divider.press("Home");
  await expect.poll(async () => Math.round((await pane.boundingBox())?.width ?? 0)).toBe(320);
  await divider.press("ArrowLeft");
  await expect(divider).toHaveAttribute("aria-valuenow", "344");
  await divider.press("End");
  await expect.poll(async () => Math.round((await page.locator("main.workspace").boundingBox())?.width ?? 0)).toBeGreaterThanOrEqual(320);
  await divider.press("Enter");
  const bounds = await divider.boundingBox();
  if (!bounds) throw new Error("Missing divider");
  await page.mouse.move(bounds.x + 3, bounds.y + 30);
  await page.mouse.down();
  await page.mouse.move(bounds.x - 60, 10, { steps: 5 });
  await page.mouse.up();
  await expect(divider).toHaveAttribute("aria-valuenow", "543");
  await expect.poll(async () => Math.round((await pane.boundingBox())?.width ?? 0)).toBe(543);
  await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.getItem("fixture-workspace") ?? "{}").workspace?.view.documentWidth)).toBe(543);
  await page.reload();
  await page.getByRole("button", { name: "Untitled HTML Open HTML artifact" }).click();
  await expect(pane).toHaveCSS("flex-basis", "543px");
  await page.setViewportSize({ width: 1000, height: 800 });
  await expect.poll(async () => Math.round((await pane.boundingBox())?.width ?? 0)).toBeLessThan(543);
  await page.setViewportSize({ width: 720, height: 520 });
  await expect(divider).toBeHidden();
  await expect(pane).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.getByRole("button", { name: "Back to chat" }).click();
  await expect(page.getByRole("textbox", { name: "Message" })).toBeVisible();
});

test("fixture-isolated preview visibly retains root/body CSS, grids and colors while banning resources and parent access", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openWorkspace(page);
  const outbound: string[] = [];
  await page.route("https://preview-security.invalid/**", (route) => { outbound.push(route.request().url()); return route.abort(); });
  await createChatArtifact(page);
  await page.getByRole("textbox", { name: "HTML source" }).fill(`<!doctype html><html class="theme"><head><style>
    @import "https://preview-security.invalid/import";
    @font-face {font-family:bad;src:url(https://preview-security.invalid/font)}
    html.theme {--tone:rgb(20,40,80)}
    body.page {margin:0;background:var(--tone);color:white;font-family:serif}
    .grid {display:grid;grid-template-columns:1fr 1fr;gap:12px;padding:24px;background:linear-gradient(90deg,#4535aa,#a03668)}
    .tile {background:#168060;padding:20px;border-radius:16px;background-image:url(https://preview-security.invalid/image)}
    @media(max-width:700px){h1{font-size:30px}}
    </style></head><body class="page"><main class="grid"><div class="tile"><h1 style="color:#ffee55">Styled card</h1></div><div class="tile">Second card</div></main>
    <script>window.previewRan=true;fetch("https://preview-security.invalid/script")</script>
    <a href="https://preview-security.invalid/link" onclick="window.previewRan=true">No navigation</a>
    <form action="https://preview-security.invalid/form"><button>Inert action</button></form><iframe src="https://preview-security.invalid/frame"></iframe>
    </body></html>`);
  await page.getByRole("tab", { name: "Preview", exact: true }).click();
  const frame = page.frameLocator('iframe[title="HTML preview"]');
  await expect(frame.locator("body")).toHaveCSS("background-color", "rgb(20, 40, 80)");
  await expect(frame.locator(".grid")).toHaveCSS("display", "grid");
  await expect(frame.locator(".grid")).toHaveCSS("background-image", /linear-gradient/);
  await expect(frame.locator("h1")).toHaveCSS("color", "rgb(255, 238, 85)");
  await expect(frame.locator("h1")).toHaveCSS("font-size", "30px");
  await expect(frame.locator(".tile").first()).toHaveCSS("background-image", "none");
  const first = await frame.locator(".tile").first().boundingBox();
  const second = await frame.locator(".tile").last().boundingBox();
  expect((second?.x ?? 0) - (first?.x ?? 0)).toBeGreaterThan(100);
  expect(first?.y).toBe(second?.y);
  await expect(frame.locator("script,iframe,form,a[href],button[onclick]")).toHaveCount(0);
  expect(await frame.locator("body").evaluate(() => {
    try { void window.parent.document; return false; } catch { return true; }
  })).toBe(true);
  expect(await frame.locator("body").evaluate(() => "__TAURI_INTERNALS__" in window || "previewRan" in window)).toBe(false);
  await frame.getByText("No navigation").click();
  expect(outbound).toEqual([]);
  await page.screenshot({ path: testInfo.outputPath("styled-preview.png") });
  for (let index = 0; index < 6; index++) {
    await page.getByRole("tab", { name: "Code", exact: true }).click();
    await page.getByRole("tab", { name: "Preview", exact: true }).click();
    await expect(frame.getByText("Styled card")).toBeVisible();
  }
});

test("message paste attaches files together and leaves text paste to the editor", async ({ page }) => {
  await openWorkspace(page);
  await expect(page.getByRole("button", { name: "Attach", exact: true })).toBeEnabled();
  const message = page.getByRole("textbox", { name: "Message" });
  await message.fill("Keep this draft");
  const prevented = await message.evaluate((editor) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", "clipboard text");
    const paste = () => !editor.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
    const text = paste();
    clipboardData.items.add(new File(["notes"], "notes.txt", { type: "text/plain" }));
    const png = document.createElement("canvas").toDataURL().split(",")[1];
    clipboardData.items.add(new File([Uint8Array.from(atob(png), c => c.charCodeAt(0))], "image.png", { type: "image/png" }));
    return [text, paste()];
  });
  expect(prevented).toEqual([false, true]);
  await expect(message).toHaveValue("Keep this draft");
  await expect(page.getByText("notes.txt · Ready", { exact: false })).toBeVisible();
  await expect(page.getByRole("img", { name: "image.png" })).toBeVisible();
});

test("attachments prepare explicitly, persist references before send, and preserve newer composition during save", async ({ page }) => {
  await openWorkspace(page);
  await expect(page.getByRole("button", { name: "Attach", exact: true })).toBeVisible();
  const picker = page.getByLabel("Attach documents or images");
  await picker.setInputFiles({ name: "notes.md", mimeType: "text/markdown", buffer: Buffer.from("# Actual attachment\nuntrusted 🪴") });
  await expect(page.getByText("notes.md · Ready", { exact: false })).toBeVisible();
  const uploaded = await page.evaluate(() => JSON.parse(sessionStorage.getItem("fixture-upload") ?? "{}"));
  expect(uploaded.text).toBe("# Actual attachment\nuntrusted 🪴");
  expect(uploaded.bytes).toEqual([...Buffer.from(uploaded.text)]);
  await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.getItem("fixture-commands") ?? "[]").includes("run_turn"))).toBe(false);
  const message = page.getByRole("textbox", { name: "Message" });
  await message.fill("Captured composition");
  await message.press("Shift+Enter");
  expect(await page.evaluate(() => sessionStorage.getItem("fixture-request"))).toBeNull();
  await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.getItem("fixture-workspace") ?? "{}").workspace?.drafts.chat)).toBe("Captured composition\n");
  await page.evaluate(() => window.dispatchEvent(new Event("hold-workspace-save")));
  await page.getByRole("button", { name: "Send message" }).click();
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem("fixture-save-held"))).toBe("true");
  await message.fill("Next composition");
  await picker.setInputFiles({ name: "next.txt", mimeType: "text/plain", buffer: Buffer.from("Next file") });
  await expect(page.getByText("next.txt · Ready", { exact: false })).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("release-workspace-save")));
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem("fixture-request") !== null)).toBe(true);
  await expect(message).toHaveValue("Next composition");
  await expect(page.getByText("next.txt · Ready", { exact: false })).toBeVisible();
  const payload = await page.evaluate(() => ({
    request: JSON.parse(sessionStorage.getItem("fixture-request") ?? "{}"),
    saved: JSON.parse(sessionStorage.getItem("fixture-saved-at-launch") ?? "{}"),
  }));
  expect(payload.request.prompt).toBe("Captured composition");
  expect(payload.request.attachmentIds).toHaveLength(1);
  expect(payload.saved.workspace.chats[0].messages[0].attachments[0].id).toBe(payload.request.attachmentIds[0]);
  await page.evaluate(() => window.dispatchEvent(new Event("finish-turn")));
});

test("Enter sends while a new agent session discloses omitted historical attachment content", async ({ page }) => {
  await openWorkspace(page);
  await page.getByLabel("Attach documents or images").setInputFiles({
    name: "earlier.txt", mimeType: "text/plain", buffer: Buffer.from("Earlier source content"),
  });
  await expect(page.getByText("earlier.txt · Ready", { exact: false })).toBeVisible();
  const message = page.getByRole("textbox", { name: "Message" });
  await message.fill("First turn");
  await message.press("Enter");
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem("fixture-request") !== null)).toBe(true);
  await page.evaluate(() => window.dispatchEvent(new Event("finish-turn")));
  await expect(page.getByRole("button", { name: "Send message" })).toBeVisible();
  await page.reload();
  await expect(page.getByText(/Earlier attachment contents won’t be resent/)).toBeVisible();
  await message.fill("Continue without the old file");
  await message.press("Enter");
  await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.getItem("fixture-request") ?? "{}").prompt)).toContain("Not resent in this new session");
  await page.evaluate(() => window.dispatchEvent(new Event("finish-turn")));
});

test("attachment failures remain visible, removed jobs cannot resurrect, and switching chats keeps imports on the original draft", async ({ page }) => {
  await openWorkspace(page);
  const picker = page.getByLabel("Attach documents or images");
  await picker.setInputFiles({ name: "bad.exe", mimeType: "application/octet-stream", buffer: Buffer.from("bad") });
  await expect(page.getByRole("alert")).toContainText("Choose TXT");
  await expect(page.getByRole("button", { name: "Send message" })).toBeDisabled();
  await page.getByRole("button", { name: "Remove bad.exe" }).click();
  await page.evaluate(() => window.dispatchEvent(new Event("hold-upload")));
  await picker.setInputFiles({ name: "removed.txt", mimeType: "text/plain", buffer: Buffer.from("Removed") });
  await expect(page.getByRole("status").filter({ hasText: "removed.txt" })).toBeVisible();
  await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.getItem("fixture-upload") ?? "{}").name)).toBe("removed.txt");
  await page.getByRole("button", { name: "Remove removed.txt" }).click();
  await page.evaluate(() => window.dispatchEvent(new Event("release-upload")));
  await expect(page.getByText("removed.txt", { exact: false })).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event("hold-upload")));
  await picker.setInputFiles({ name: "original.txt", mimeType: "text/plain", buffer: Buffer.from("Original draft") });
  await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.getItem("fixture-upload") ?? "{}").name)).toBe("original.txt");
  await page.getByRole("button", { name: "New chat", exact: true }).click();
  await page.evaluate(() => window.dispatchEvent(new Event("release-upload")));
  await expect(page.getByText("original.txt", { exact: false })).toHaveCount(0);
  await page.getByRole("button", { name: "Test chat", exact: true }).click();
  await expect(page.getByText("original.txt · Ready", { exact: false })).toBeVisible();
  await page.reload();
  await expect(page.getByText("original.txt · Ready", { exact: false })).toBeVisible();
});

test("failed workspace save keeps attachment-only drafts and prevents provider launch", async ({ page }) => {
  await openWorkspace(page);
  await page.getByLabel("Attach documents or images").setInputFiles({ name: "keep.txt", mimeType: "text/plain", buffer: Buffer.from("Keep this") });
  await expect(page.getByText("keep.txt · Ready", { exact: false })).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("fail-workspace-save")));
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByRole("alert")).toContainText("Workspace SQLite unavailable");
  await expect(page.getByText("keep.txt · Ready", { exact: false })).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem("fixture-request"))).toBeNull();
});

test("DOCX and PDF attachments contain real extracted text and invalid imports are errors", async ({ page }) => {
  await openWorkspace(page);
  const picker = page.getByLabel("Attach documents or images");
  const bytes = await Packer.toBuffer(new Document({ sections: [{ children: [new Paragraph("Actual DOCX text 🪴")] }] }));
  await picker.setInputFiles({ name: "read.docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", buffer: bytes });
  await expect(page.getByText("read.docx · Ready", { exact: false })).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem("fixture-upload") ?? "{}").text)).toContain("Actual DOCX text 🪴");
  await picker.setInputFiles("tests/fixtures/pdf/geometry.pdf");
  await expect(page.getByText("geometry.pdf · Ready", { exact: false })).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem("fixture-upload") ?? "{}").text)).toMatch(/\w{3}/);
  await picker.setInputFiles({ name: "invalid.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-not-real") });
  await expect(page.getByRole("alert")).toContainText("invalid.pdf");
  await page.getByRole("button", { name: "Remove invalid.pdf" }).click();
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Resources << >> /Contents 4 0 R >>",
    "<< /Length 0 >>\nstream\n\nendstream",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (const [index, object] of objects.entries()) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 5\n0000000000 65535 f \n${offsets.slice(1).map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  await picker.setInputFiles({ name: "scanned-empty.pdf", mimeType: "application/pdf", buffer: Buffer.from(pdf) });
  await expect(page.getByRole("alert")).toContainText("Scanned PDFs need OCR");
});

test("images send directly using asset IDs without an extra confirmation", async ({ page }) => {
  await openWorkspace(page);
  await page.getByLabel("Attach documents or images").setInputFiles({
    name: "pixel.png", mimeType: "image/png",
    buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64"),
  });
  await expect(page.getByRole("button", { name: "Remove pixel.png" })).toBeVisible();
  const send = page.getByRole("button", { name: "Send message" });
  await expect(page.getByRole("checkbox", { name: /Send actual image bytes/ })).toHaveCount(0);
  await expect(send).toBeEnabled();
  await send.click();
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem("fixture-request") !== null)).toBe(true);
  const request = await page.evaluate(() => JSON.parse(sessionStorage.getItem("fixture-request") ?? "{}"));
  expect(request.attachmentIds).toHaveLength(1);
  expect(request.attachmentIds[0]).toMatch(/^[a-f0-9]{32}$/);
  expect(request.imageConsent).toBe(true);
  await page.evaluate(() => window.dispatchEvent(new Event("finish-turn")));
});

test("image attachments render local thumbnails in drafts and sent messages, survive reload, and release preview URLs", async ({ page }, testInfo) => {
  await page.addInitScript(() => {
    const revoke = URL.revokeObjectURL.bind(URL);
    URL.revokeObjectURL = (url) => {
      sessionStorage.setItem("fixture-revoked-images", String(Number(sessionStorage.getItem("fixture-revoked-images") ?? "0") + 1));
      revoke(url);
    };
  });
  await openWorkspace(page);
  const png = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 48;
    canvas.height = 32;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Missing canvas context");
    context.fillStyle = "#4285F4";
    context.fillRect(0, 0, 48, 32);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await page.getByLabel("Attach documents or images").setInputFiles({
    name: "preview.png", mimeType: "image/png", buffer: Buffer.from(png, "base64"),
  });
  const draft = page.locator(".attachment-chip").getByRole("img", { name: "preview.png" });
  await expect(draft).toBeVisible();
  await expect.poll(() => draft.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(48);
  const preview = page.getByRole("dialog", { name: "preview.png" });
  await draft.click();
  await expect(preview.getByRole("img")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(preview).toBeHidden();
  await page.getByRole("button", { name: "Send message" }).click();
  const sent = page.locator(".sent-attachments").getByRole("img", { name: "preview.png" });
  await expect(sent).toBeVisible();
  await expect.poll(() => sent.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(48);
  await sent.click();
  await preview.getByRole("button", { name: "Close preview" }).click();
  await expect(preview).toBeHidden();
  await expect(page.locator(".sent-attachments")).not.toContainText("preview.png");
  await page.evaluate(() => window.dispatchEvent(new Event("finish-turn")));
  await expect.poll(() => page.evaluate(() => Number(sessionStorage.getItem("fixture-revoked-images")))).toBeGreaterThan(0);
  await page.reload();
  await expect(sent).toBeVisible();
  await expect.poll(() => sent.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(48);
  await page.screenshot({ path: testInfo.outputPath("sent-image-preview.png") });
  const revoked = await page.evaluate(() => Number(sessionStorage.getItem("fixture-revoked-images")));
  await page.getByRole("button", { name: "New chat", exact: true }).click();
  await expect(sent).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => Number(sessionStorage.getItem("fixture-revoked-images")))).toBeGreaterThan(revoked);
  await page.getByRole("button", { name: "Test chat", exact: true }).click();
  await expect(sent).toBeVisible();
  await page.evaluate(() => sessionStorage.setItem("fixture-image-read-failure", "true"));
  await page.reload();
  await expect(page.getByText("Image preview unavailable: preview.png", { exact: true })).toBeVisible();
  await expect(sent).toHaveCount(0);
});

test("unsupported image transports are visible gates before provider requests", async ({ page }) => {
  await openWorkspace(page);
  await page.getByLabel("Attach documents or images").setInputFiles({ name: "image.png", mimeType: "image/png", buffer: Buffer.from([137, 80, 78, 71]) });
  await expect(page.getByRole("button", { name: "Remove image.png" })).toBeVisible();
  await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.getItem("fixture-workspace") ?? "{}").workspace?.draftAttachments.chat?.length)).toBe(1);
  for (const provider of ["antigravity", "claude"]) {
    await page.evaluate((provider) => {
      const saved = JSON.parse(sessionStorage.getItem("fixture-workspace") ?? "{}");
      saved.workspace.chats[0].provider = provider;
      saved.workspace.connections[provider] = saved.workspace.connections.codex;
      sessionStorage.setItem("fixture-workspace", JSON.stringify(saved));
    }, provider);
    await page.reload();
    await expect(page.getByRole("alert")).toContainText(provider === "antigravity" ? "text-only" : "not locally verified");
    await expect(page.getByRole("button", { name: "Send message" })).toBeDisabled();
    expect(await page.evaluate(() => sessionStorage.getItem("fixture-request"))).toBeNull();
  }
});

test("new-chat failed sends keep the draft and retry without a duplicate user message", async ({ page }) => {
  await openWorkspace(page);
  await page.getByRole("button", { name: "New chat", exact: true }).click();
  const message = page.getByRole("textbox", { name: "Message" });
  await message.fill("New draft");
  await page.getByLabel("Attach documents or images").setInputFiles({ name: "new.txt", mimeType: "text/plain", buffer: Buffer.from("New attachment") });
  await expect(page.getByText("new.txt · Ready", { exact: false })).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("fail-workspace-save")));
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByRole("alert")).toContainText("SQLite unavailable");
  await expect(message).toHaveValue("New draft");
  await expect(page.getByText("new.txt · Ready", { exact: false })).toBeVisible();
  await expect(page.locator(".message-user")).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event("recover-workspace-save")));
  await page.getByRole("button", { name: "Send message" }).click();
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem("fixture-request") !== null)).toBe(true);
  await expect(page.locator(".message-user")).toHaveCount(1);
  await expect(message).toHaveValue("");
  await page.evaluate(() => window.dispatchEvent(new Event("finish-turn")));
});

test("text attachment truncation is bounded and disclosed", async ({ page }) => {
  await openWorkspace(page);
  await page.getByLabel("Attach documents or images").setInputFiles({ name: "bounded.txt", mimeType: "text/plain", buffer: Buffer.from("🪴".repeat(40_001)) });
  await expect(page.getByText("Only the first 40,000 text characters will be sent.")).toBeVisible();
  const text = await page.evaluate(() => JSON.parse(sessionStorage.getItem("fixture-upload") ?? "{}").text);
  expect(Array.from(text)).toHaveLength(40_000);
  await expect(page.getByText("bounded.txt · Ready · 40,000 text characters")).toBeVisible();
});

test("PDF attachment timeout covers stalled text extraction after successful loading and stops the worker", async ({ page }) => {
  await page.addInitScript(() => {
    const postMessage = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function(message: unknown, transfer?: Transferable[] | StructuredSerializeOptions) {
      if (typeof message === "object" && message !== null && "action" in message && message.action === "GetTextContent") {
        sessionStorage.setItem("fixture-text-extraction-held", "true");
        return;
      }
      Reflect.apply(postMessage, this, [message, transfer]);
    };
  });
  await openWorkspace(page);
  await page.getByLabel("Attach documents or images").setInputFiles("tests/fixtures/pdf/geometry.pdf");
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem("fixture-text-extraction-held"))).toBe("true");
  await expect(page.getByRole("alert")).toContainText("Attachment preparation took too long", { timeout: 27_000 });
  await expect.poll(() => page.workers().length).toBe(0);
  expect(await page.evaluate(() => sessionStorage.getItem("fixture-upload"))).toBeNull();
  expect(await page.evaluate(() => sessionStorage.getItem("fixture-request"))).toBeNull();
});

test("recovers a backed-up draft after a write failure and reload", async ({ page }) => {
  await openWorkspace(page);
  await createChatArtifact(page);
  const source = page.getByRole("textbox", { name: "HTML source" });
  await expect(source).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("fail-save")));
  await source.fill("<p>Keep my draft</p>");
  await expect(page.getByRole("alert")).toContainText("SQLite temporarily unavailable");
  await page.getByRole("button", { name: "Back to chat" }).click();
  await page.getByRole("button", { name: "Untitled HTML Open HTML artifact" }).click();
  await expect(source).toHaveValue("<p>Keep my draft</p>");
  await page.reload();
  await page.getByRole("button", { name: "Untitled HTML Open HTML artifact" }).click();
  await expect(source).toHaveValue("<p>Keep my draft</p>");
  await expect(page.getByText("Recovered draft", { exact: true })).toBeVisible();
  await source.fill("<p>Latest recovered draft</p>");
  await expect(page.getByText("Recovered draft", { exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Untitled HTML Open HTML artifact" }).click();
  await expect(source).toHaveValue("<p>Latest recovered draft</p>");
  await page.getByRole("button", { name: "Retry save" }).click();
  await expect(page.getByText("Saved on this Mac")).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Untitled HTML Open HTML artifact" }).click();
  await expect(source).toHaveValue("<p>Latest recovered draft</p>");
});

test("warns when draft staging fails and retries without losing the visible edits", async ({ page }) => {
  await openWorkspace(page);
  await createChatArtifact(page);
  const source = page.getByRole("textbox", { name: "HTML source" });
  await expect(source).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("fail-stage")));
  await source.fill("<p>Not yet backed up</p>");
  await expect(page.getByRole("alert")).toContainText("Your latest edits aren’t backed up");
  const protectedUnload = await page.evaluate(() => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(protectedUnload).toBe(true);
  await page.getByRole("button", { name: "Back to chat" }).click();
  await page.getByRole("button", { name: "Untitled HTML Open HTML artifact" }).click();
  await expect(source).toHaveValue("<p>Not yet backed up</p>");
  await page.getByRole("button", { name: "Retry save" }).click();
  await expect(page.getByText("Saved on this Mac")).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Untitled HTML Open HTML artifact" }).click();
  await expect(source).toHaveValue("<p>Not yet backed up</p>");
});

test("preserves the newer saved version and lets a recovered conflict become a copy", async ({ page }) => {
  await openWorkspace(page);
  await createChatArtifact(page);
  const source = page.getByRole("textbox", { name: "HTML source" });
  await expect(source).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("external-document-save")));
  await source.fill("<p>Local conflicting edit</p>");
  await expect(page.getByRole("alert")).toContainText("A newer saved version exists");
  await page.reload();
  await page.getByRole("button", { name: "Untitled HTML Open HTML artifact" }).click();
  await expect(source).toHaveValue("<p>Local conflicting edit</p>");
  await expect(page.getByRole("button", { name: "Retry save" })).toHaveCount(0);
  await page.getByRole("button", { name: "Save edits as copy" }).click();
  await expect(page.getByRole("textbox", { name: "Document title" })).toHaveValue("Untitled HTML (copy)");
  await expect(source).toHaveValue("<p>Local conflicting edit</p>");
  await expect(page.getByRole("button", { name: "Untitled HTML (copy) Open recovery copy" })).toBeVisible();
  await page.getByRole("button", { name: "Back to chat" }).click();
  await page.reload();
  await page.getByRole("button", { name: "Untitled HTML (copy) Open recovery copy" }).click();
  await expect(source).toHaveValue("<p>Local conflicting edit</p>");
  await page.getByRole("button", { name: "Untitled HTML Open HTML artifact" }).click();
  await expect(source).toHaveValue("<p>External winner</p>");
});

for (const request of ["Create a landing page for my product", "Design a UI card"]) {
  test(`${request}: opens a styled chat-owned artifact without a global library`, async ({ page }) => {
    const response = "```tnia-artifact\n" + JSON.stringify({
      version: 1, kind: "html", title: "Product design",
      source: "<!doctype html><html><head><style>body{background:#123456;color:white}.card{display:grid;padding:24px}</style></head><body><main class='card'><h1>Product design</h1><p>Made for this chat</p></main></body></html>",
    }) + "\n```";
    await openWorkspace(page, response);
    const orphan = {
      summary: { id: "a".repeat(32), title: "Stored orphan", kind: "html", revision: 1 },
      content: { kind: "html", source: "<p>Do not delete me</p>" },
    };
    await page.evaluate((orphan) => sessionStorage.setItem("fixture-documents", JSON.stringify({ [orphan.summary.id]: orphan })), orphan);
    await page.reload();
    const sidebar = page.locator(".sidebar");
    const noLibrary = async () => {
      await expect(sidebar.getByText(/^(Documents|New HTML|New Word|Import file…|Stored orphan|Product design)$/)).toHaveCount(0);
      await expect(sidebar.locator(".document-navigation,.document-list,.document-link")).toHaveCount(0);
      await expect(page.getByLabel("Select an HTML, Word, or PDF file")).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Attach", exact: true })).toBeVisible();
    };
    await noLibrary();
    await page.getByRole("textbox", { name: "Message" }).fill(request);
    await page.getByRole("button", { name: "Send message" }).click();
    const pane = page.getByRole("complementary", { name: "Document pane" });
    await expect(page.getByText("Preparing artifact…")).toBeVisible();
    await expect(pane).toHaveCount(0);
    await page.evaluate(() => window.dispatchEvent(new Event("finish-turn")));
    await expect(pane).toBeVisible();
    await expect(page.getByRole("tab", { name: "Preview" })).toHaveAttribute("aria-selected", "true");
    const preview = page.frameLocator('iframe[title="HTML preview"]');
    await expect(preview.locator("body")).toHaveCSS("background-color", "rgb(18, 52, 86)");
    await expect(preview.locator(".card")).toHaveCSS("display", "grid");
    await noLibrary();
    await page.getByRole("tab", { name: "Code", exact: true }).click();
    const source = page.getByRole("textbox", { name: "HTML source" });
    await source.fill("<h1>My saved design</h1>");
    await expect(page.getByText("Saved on this Mac")).toBeVisible();
    await page.getByRole("button", { name: "Back to chat" }).click();
    const card = page.getByRole("button", { name: "Product design Open HTML artifact" });
    await card.click();
    await expect(source).toHaveValue("<h1>My saved design</h1>");
    await page.getByRole("button", { name: "New chat", exact: true }).click();
    await expect(pane).toHaveCount(0);
    await expect(card).toHaveCount(0);
    await page.getByRole("textbox", { name: "Message" }).fill("Another chat");
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(page.getByText("Preparing artifact…")).toBeVisible();
    await page.getByRole("button", { name: "Test chat", exact: true }).click();
    await page.evaluate(() => window.dispatchEvent(new Event("finish-turn")));
    await expect(page.getByRole("button", { name: "Send message" })).toBeVisible();
    await expect(pane).toHaveCount(0);
    await card.click();
    await expect(source).toHaveValue("<h1>My saved design</h1>");
    await page.getByRole("button", { name: "Another chat", exact: true }).click();
    await expect(pane).toHaveCount(0);
    await card.click();
    await expect(source).not.toHaveValue("<h1>My saved design</h1>");
    await page.getByRole("button", { name: "Test chat", exact: true }).click();
    await expect(pane).toHaveCount(0);
    await page.reload();
    await card.click();
    await expect(source).toHaveValue("<h1>My saved design</h1>");
    const documents = await page.evaluate(() => JSON.parse(sessionStorage.getItem("fixture-documents") ?? "{}"));
    expect(documents[orphan.summary.id]).toEqual(orphan);
    expect(Object.values(documents)).toHaveLength(3);
    expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem("fixture-commands") ?? "[]").includes("list_documents"))).toBe(false);
    await noLibrary();
  });
}

test("automatic artifact failures appear in the viewer and retry through the owning card", async ({ page }) => {
  await openWorkspace(page, offer);
  await page.evaluate(() => window.dispatchEvent(new Event("fail-create")));
  await page.getByRole("textbox", { name: "Message" }).fill("Design my landing page");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByText("Preparing artifact…").first()).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("finish-turn")));
  await expect(page.getByRole("alert")).toContainText("Artifact SQLite unavailable");
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(page.getByRole("tab", { name: "Preview" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: "Back to chat" }).click();
  await page.getByRole("button", { name: "Launch page Open HTML artifact" }).click();
  await expect(page.getByRole("textbox", { name: "HTML source" })).toHaveValue("<h1>Offer body</h1>");
});

test("failed chat linking retains the original recovery draft until a copy is safely linked", async ({ page }) => {
  await openWorkspace(page);
  await createChatArtifact(page);
  const source = page.getByRole("textbox", { name: "HTML source" });
  await page.evaluate(() => window.dispatchEvent(new Event("external-document-save")));
  await source.fill("<p>Never lose this conflict</p>");
  await expect(page.getByRole("alert")).toContainText("A newer saved version exists");
  await page.evaluate(() => window.dispatchEvent(new Event("fail-workspace-save")));
  await page.getByRole("button", { name: "Save edits as copy" }).click();
  await expect(page.getByText("Save the chat before closing this recovery copy.", { exact: false })).toBeVisible();
  const drafts = await page.evaluate(() => JSON.parse(sessionStorage.getItem("fixture-drafts") ?? "{}"));
  expect(JSON.stringify(drafts)).toContain("Never lose this conflict");
  await page.reload();
  await page.getByRole("button", { name: "Untitled HTML Open HTML artifact" }).click();
  await expect(source).toHaveValue("<p>Never lose this conflict</p>");
  await page.getByRole("button", { name: "Save edits as copy" }).click();
  await expect(page.getByRole("button", { name: "Untitled HTML (copy) Open recovery copy" })).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Untitled HTML (copy) Open recovery copy" }).click();
  await expect(source).toHaveValue("<p>Never lose this conflict</p>");
});

test("opens only valid completed offers explicitly and reuses the edited artifact", async ({ page }) => {
  await openWorkspace(page, offer);
  const message = page.getByRole("textbox", { name: "Message" });
  await message.fill("Make a page");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByText("Preparing artifact…").first()).toBeVisible();
  await expect(page.getByRole("button", { name: /Open HTML artifact/ })).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event("finish-turn")));
  const card = page.getByRole("button", { name: "Launch page Open HTML artifact" });
  await expect(card).toBeVisible();
  await expect(page.getByRole("button", { name: /Open HTML artifact/ })).toHaveCount(1);
  await expect(page.getByRole("log").locator("code")).toHaveText(/Invalid offer/);
  await expect(page.getByRole("complementary", { name: "Document pane" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Preview" })).toHaveAttribute("aria-selected", "true");
  await card.click();
  const source = page.getByRole("textbox", { name: "HTML source" });
  await expect(source).toHaveValue("<h1>Offer body</h1>");
  await source.fill("<h1>My edited copy</h1>");
  await expect(page.getByText("Saved on this Mac")).toBeVisible();
  await page.reload();
  await card.click();
  await expect(source).toHaveValue("<h1>My edited copy</h1>");
  await expect(page.locator(".sidebar").getByRole("button", { name: "Launch page", exact: true })).toHaveCount(0);

  await page.getByRole("button", { name: "Back to chat" }).click();
  await message.fill("Continue");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByRole("button", { name: "Stop response" })).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("finish-turn")));
  const prompt = await page.evaluate(() => sessionStorage.getItem("fixture-prompt"));
  expect(prompt).toContain("[HTML artifact: Launch page]");
  expect(prompt).not.toContain("Offer body");
  expect(prompt).not.toContain("My edited copy");
});

test("does not enable artifact offers on a stopped response", async ({ page }) => {
  await openWorkspace(page, offer);
  const message = page.getByRole("textbox", { name: "Message" });
  await message.fill("Make a page");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByText("Preparing artifact…").first()).toBeVisible();
  await page.getByRole("button", { name: "Stop response" }).click();
  await page.evaluate(() => window.dispatchEvent(new Event("finish-turn")));
  await expect(page.getByText("Response stopped.", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Open HTML artifact/ })).toHaveCount(0);
});

test("imports only explicitly chosen, bounded UTF-8 HTML", async ({ page }) => {
  await openWorkspace(page, "", false, true);
  const picker = page.getByLabel("Select an HTML, Word, or PDF file");
  await picker.setInputFiles({ name: "oversize.html", mimeType: "text/html", buffer: Buffer.alloc(256 * 1024 + 1) });
  await expect(page.getByRole("alert")).toContainText("256 KiB");
  await page.getByRole("button", { name: "Back to chat" }).click();
  await picker.setInputFiles({ name: "imported.html", mimeType: "text/html", buffer: Buffer.from("  <h1>Café</h1>\n\n") });
  await expect(page.getByRole("textbox", { name: "Document title" })).toHaveValue("imported");
  await expect(page.getByRole("textbox", { name: "HTML source" })).toHaveValue("  <h1>Café</h1>\n\n");
});

test("formats, saves and reopens a chat-owned Word draft", async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 520 });
  await openWorkspace(page, draftOffer("word"));
  await createChatArtifact(page);
  const title = page.getByRole("textbox", { name: "Document title" });
  await title.fill("Local report");
  await title.press("Enter");
  const body = page.getByRole("textbox", { name: "Word document body" });
  await body.click();
  await page.keyboard.insertText("Heading");
  await page.getByRole("button", { name: "Heading 2" }).click();
  await expect(body.getByRole("heading", { name: "Heading", level: 2 })).toBeVisible();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Bold", exact: true }).click();
  await page.keyboard.insertText("Bold draft");
  await expect(body.locator("strong")).toHaveText("Bold draft");
  await expect(page.getByText("Saved on this Mac")).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Untitled Word document Open Word draft" }).click();
  await expect(title).toHaveValue("Local report");
  await expect(body.locator("strong")).toHaveText("Bold draft");
});

test("imports a Word package, edits it, exports real DOCX and imports the copy", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openWorkspace(page, "", false, true);
  const source = await Packer.toBuffer(new Document({
    sections: [{ children: [
      new Paragraph({ text: "Original heading", heading: HeadingLevel.HEADING_1 }),
      new Paragraph({ children: [new TextRun({ text: "Initial emphasis", italics: true })] }),
      new Paragraph({ text: "First point", bullet: { level: 0 } }),
      new Table({ rows: [new TableRow({ children: [new TableCell({ children: [new Paragraph("Cell text")] })] })] }),
    ] }],
  }));
  const filePicker = page.getByLabel("Select an HTML, Word, or PDF file");
  await filePicker.setInputFiles({ name: "original.docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", buffer: source });
  const body = page.getByRole("textbox", { name: "Word document body" });
  await expect(body.getByRole("heading", { name: "Original heading" })).toBeVisible();
  await expect(body.locator("em")).toHaveText("Initial emphasis");
  await expect(body.locator("li")).toHaveText("First point");
  await expect(body.getByRole("cell", { name: "Cell text" })).toBeVisible();
  await page.getByText("Import notes", { exact: true }).click();
  await expect(page.getByText(/Page layout, custom styles/)).toBeVisible();
  const heading = body.getByRole("heading", { name: "Original heading" });
  await heading.click();
  await heading.evaluate((element) => {
    const selection = window.getSelection();
    selection?.selectAllChildren(element);
    selection?.collapseToEnd();
  });
  await page.keyboard.insertText(" revised");
  await page.getByRole("button", { name: /Export Word copy/ }).click();
  await expect(page.getByText("Word copy exported.")).toBeVisible({ timeout: 20_000 });

  const bytes = await page.evaluate(() => JSON.parse(sessionStorage.getItem("fixture-export") ?? "[]"));
  const zip = new ZipReader(new Uint8ArrayReader(Uint8Array.from(bytes)));
  const parts = await zip.getEntries();
  const xml = parts.find(({ filename }) => filename === "word/document.xml");
  if (!xml || xml.directory) throw new Error("Exported archive is missing word/document.xml");
  const xmlText = await xml.getData(new TextWriter());
  expect(xmlText).toContain("Original heading revised");
  expect(xmlText).toContain("<w:tbl>");
  expect(xmlText).toContain("<w:numPr>");
  expect(xmlText).toContain("<w:i");
  await zip.close();
  if (process.env.TNIA_WORD_FIXTURES) {
    await mkdir(process.env.TNIA_WORD_FIXTURES, { recursive: true });
    await writeFile(`${process.env.TNIA_WORD_FIXTURES}/roundtrip-${test.info().project.name}.docx`, Buffer.from(bytes));
  }
  await filePicker.setInputFiles({ name: "edited copy.docx", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", buffer: Buffer.from(bytes) });
  await expect(body.getByRole("heading", { name: "Original heading revised" })).toBeVisible();
  await expect(body.locator("li")).toHaveText("First point");
  await expect(body.getByRole("cell", { name: "Cell text" })).toBeVisible();
});

test("discarding a recovered draft requires confirmation and retains the saved version", async ({ page }) => {
  await openWorkspace(page);
  await createChatArtifact(page);
  const source = page.getByRole("textbox", { name: "HTML source" });
  await expect(source).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("fail-save")));
  await source.fill("<p>Abandoned edit</p>");
  await expect(page.getByRole("alert")).toContainText("backed up on this Mac");
  await page.reload();
  await page.getByRole("button", { name: "Untitled HTML Open HTML artifact" }).click();
  await page.getByRole("button", { name: "Discard draft…" }).click();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(source).toHaveValue("<p>Abandoned edit</p>");
  await page.getByRole("button", { name: "Discard draft…" }).click();
  await page.getByRole("button", { name: "Discard edits", exact: true }).click();
  await expect(source).toHaveValue(/Start writing here/);
  await expect(page.getByText("Saved on this Mac")).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Untitled HTML Open HTML artifact" }).click();
  await expect(source).toHaveValue(/Start writing here/);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("recovers Word rich text after a failed autosave and saves it on explicit retry", async ({ page }) => {
  await openWorkspace(page, draftOffer("word"));
  await createChatArtifact(page);
  const body = page.getByRole("textbox", { name: "Word document body" });
  await expect(body).toBeVisible();
  await body.click();
  await page.getByRole("button", { name: "Italic", exact: true }).click();
  await page.evaluate(() => window.dispatchEvent(new Event("fail-save")));
  await page.keyboard.insertText("Recover this emphasis");
  await expect(page.getByRole("alert")).toContainText("backed up on this Mac");
  await page.reload();
  await page.getByRole("button", { name: "Untitled Word document Open Word draft" }).click();
  await expect(body.locator("em")).toHaveText("Recover this emphasis");
  await expect(page.getByText("Recovered draft", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Retry save" }).click();
  await expect(page.getByText("Saved on this Mac")).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Untitled Word document Open Word draft" }).click();
  await expect(body.locator("em")).toHaveText("Recover this emphasis");
});

test("rejects invalid rich-text changes instead of showing unsaved content as saved", async ({ page }) => {
  await openWorkspace(page, draftOffer("word"));
  await createChatArtifact(page);
  const body = page.getByRole("textbox", { name: "Word document body" });
  await body.click();
  await page.keyboard.insertText("Valid text");
  await page.keyboard.insertText("\u0001invalid");
  await expect(page.getByRole("alert")).toContainText("The change was not applied");
  await expect(body).toHaveText("Valid text");
  await page.keyboard.insertText("x".repeat(512 * 1024));
  await expect(page.getByRole("alert")).toContainText("512 KiB");
  await expect(body).toHaveText("Valid text");
  await expect(page.getByText("Saved on this Mac")).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Untitled Word document Open Word draft" }).click();
  await expect(body).toHaveText("Valid text");
});

test("Word offers sanitize executable markup, URLs and attributes without fetching resources", async ({ page }) => {
  const response = "```tnia-artifact\n" + JSON.stringify({
    version: 1, kind: "word", title: "Safe Word",
    source: '<h1 onclick="alert(1)">Safe heading</h1><p><strong>Bold</strong> <em>Italic</em>'
      + '<a href="https://word-probe.invalid/">Link text</a><img src="https://word-probe.invalid/image"></p>'
      + '<script>alert(1)</script><iframe src="https://word-probe.invalid/frame"></iframe>'
      + '<svg><script>alert(1)</script></svg><style>@import "https://word-probe.invalid/style";</style>',
  }) + "\n```";
  const requests: string[] = [];
  await page.route("https://word-probe.invalid/**", (route) => {
    requests.push(route.request().url());
    return route.abort();
  });
  await openWorkspace(page, response);
  const message = page.getByRole("textbox", { name: "Message" });
  await message.fill("Make a Word draft");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByText("Preparing artifact…")).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("finish-turn")));
  await page.getByRole("button", { name: "Safe Word Open Word draft" }).click();
  const body = page.getByRole("textbox", { name: "Word document body" });
  await expect(body.getByRole("heading", { name: "Safe heading" })).toBeVisible();
  await expect(body.locator("strong")).toHaveText("Bold");
  await expect(body.locator("em")).toHaveText("Italic");
  await expect(body).toContainText("Link text");
  await expect(body.locator("script, style, a, img, iframe, svg, [onclick]")).toHaveCount(0);
  expect(requests).toEqual([]);
  await page.getByRole("button", { name: "Back to chat" }).click();
  await message.fill("Continue");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(page.getByRole("button", { name: "Stop response" })).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("finish-turn")));
  const prompt = await page.evaluate(() => sessionStorage.getItem("fixture-prompt"));
  expect(prompt).toContain("[Word artifact: Safe Word]");
  expect(prompt).not.toContain("Safe heading");
  expect(prompt).not.toContain("word-probe.invalid");
});

async function zipFixture(parts: [string, string][]) {
  const writer = new ZipWriter(new Uint8ArrayWriter(), { useWebWorkers: false, level: 6 });
  for (const [name, text] of parts) {
    await writer.add(name, new Uint8ArrayReader(new TextEncoder().encode(text)));
  }
  return Buffer.from(await writer.close());
}

test("bounds DOCX archives and rejects unsafe XML and paths before conversion", async ({ page }) => {
  await openWorkspace(page, "", false, true);
  const picker = page.getByLabel("Select an HTML, Word, or PDF file");
  const cases: { name: string; parts?: [string, string][]; bytes?: Buffer; error: string }[] = [
    { name: "oversize", bytes: Buffer.alloc(8 * 1024 * 1024 + 1), error: "8 MiB" },
    { name: "missing", parts: [["unrelated.xml", "<root/>"]], error: "missing required parts" },
    { name: "traversal", parts: [["../escape.xml", "<root/>"]], error: "Unsafe filename" },
    { name: "duplicate", parts: [["part.xml", "<x/>"], ["PART.xml", "<x/>"]], error: "unsafe or duplicate ZIP path" },
    { name: "entity", parts: [["word/document.xml", '<!DOCTYPE x [<!ENTITY x SYSTEM "file:///etc/passwd">]><x>&x;</x>']], error: "entity declarations" },
    { name: "macro", parts: [["word/vbaProject.bin", "macro"]], error: "Macro-enabled" },
    { name: "part", parts: [["word/document.xml", "<x>" + "x".repeat(4 * 1024 * 1024) + "</x>"]], error: "4 MiB" },
    { name: "entries", parts: Array.from({ length: 257 }, (_, index) => [`part${index}.xml`, "<x/>"]), error: "too many ZIP entries" },
    { name: "expanded", parts: Array.from({ length: 7 }, (_, index) => [`part${index}.xml`, "<x>" + "x".repeat(4 * 1024 * 1024 - 7) + "</x>"]), error: "24 MiB" },
  ];
  for (const item of cases) {
    const buffer = item.bytes ?? await zipFixture(item.parts ?? []);
    await picker.setInputFiles({ name: `${item.name}.docx`, mimeType: "application/zip", buffer });
    await expect(page.getByRole("alert")).toContainText(item.error, { timeout: 20_000 });
    await page.getByRole("button", { name: "Back to chat" }).click();
  }
  await expect(page.locator(".document-link")).toHaveCount(0);
});

test("rejects inconsistent ZIP size metadata before importing a forged package", async ({ page }) => {
  await openWorkspace(page, "", false, true);
  const forged = await zipFixture([["word/document.xml", "<x>" + "x".repeat(4 * 1024 * 1024) + "</x>"]]);
  let patched = false;
  for (let index = 0; index < forged.length - 46; index++) {
    if (forged.readUInt32LE(index) === 0x02014b50) {
      forged.writeUInt32LE(128, index + 24);
      patched = true;
      break;
    }
  }
  expect(patched).toBe(true);
  await page.getByLabel("Select an HTML, Word, or PDF file").setInputFiles({
    name: "understated.docx", mimeType: "application/zip", buffer: forged,
  });
  await expect(page.getByRole("alert")).toContainText("Ambiguous archive");
  await expect(page.locator(".document-link")).toHaveCount(0);
});

test("DOCX external relationships and image bytes are omitted without network access", async ({ page }) => {
  await openWorkspace(page, "", false, true);
  const requests: string[] = [];
  await page.route("https://word-probe.invalid/**", (route) => {
    requests.push(route.request().url());
    return route.abort();
  });
  const buffer = await zipFixture([
    ["[Content_Types].xml", '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'],
    ["_rels/.rels", '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'],
    ["word/document.xml", '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body><w:p><w:hyperlink r:id="remote"><w:r><w:t>External link text</w:t></w:r></w:hyperlink></w:p>'
      + '<w:p><w:r><w:drawing><wp:inline xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><wp:docPr id="1" name="Remote"/><a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:link="remoteImage"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>'
      + '</w:body></w:document>'],
    ["word/_rels/document.xml.rels", '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="remote" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" TargetMode="External" Target="https://word-probe.invalid/"/><Relationship Id="remoteImage" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" TargetMode="External" Target="https://word-probe.invalid/linked.png"/></Relationships>'],
    ["word/media/image.png", "unused binary image"],
  ]);
  await page.getByLabel("Select an HTML, Word, or PDF file").setInputFiles({ name: "external.docx", mimeType: "application/zip", buffer });
  const body = page.getByRole("textbox", { name: "Word document body" });
  await expect(body).toHaveText("External link text");
  await expect(body.locator("a, img")).toHaveCount(0);
  await page.getByText("Import notes", { exact: true }).click();
  await expect(page.getByText("External links and referenced files were not opened.")).toBeVisible();
  await expect(page.getByText("Images, embedded files, and other binary objects were omitted.")).toBeVisible();
  expect(requests).toEqual([]);
});

const pdfFixture = (name: string) => new URL(`./fixtures/pdf/${name}`, import.meta.url).pathname;
async function importPdfFixture(page: Page, name = "geometry.pdf") {
  await page.getByLabel("Select an HTML, Word, or PDF file").setInputFiles(pdfFixture(name));
  await expect(page.getByRole("button", { name: "Select page text", exact: true })).toBeEnabled({ timeout: 25_000 });
}
async function savedPdf(page: Page) {
  return page.evaluate(() => {
    const documents: Record<string, LocalDocument> = JSON.parse(sessionStorage.getItem("fixture-documents") ?? "{}");
    const item = Object.values(documents).find((entry) => entry.content.kind === "pdf");
    if (!item || item.content.kind !== "pdf") throw new Error("Missing saved PDF");
    return { summary: item.summary, content: item.content };
  });
}
test("reads and selects rotated cropped PDF pages, changes zoom and reopens immutable originals", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openWorkspace(page, "", false, true);
  const workers: string[] = [];
  page.on("worker", (worker) => workers.push(worker.url()));
  await importPdfFixture(page);
  const initial = await savedPdf(page);
  const original = await readFile(pdfFixture("geometry.pdf"));
  expect(initial.content.original.sha256).toBe(createHash("sha256").update(original).digest("hex"));
  expect(initial.content.pages.map((entry) => entry.rotation)).toEqual([0, 90, 180, 270, 90]);
  expect(initial.content.pages[4].userUnit).toBe(2);
  const select = page.getByRole("button", { name: "Select page text", exact: true });
  for (let index = 0; index < 5; index++) {
    await page.getByRole("spinbutton", { name: "PDF page", exact: true }).fill(String(index + 1));
    await page.getByRole("spinbutton", { name: "PDF page", exact: true }).press("Enter");
    await expect(select).toBeEnabled();
    await expect(page.locator(".textLayer")).toContainText("PDF geometry fixture");
    await page.locator(".textLayer").evaluate((layer) => {
      const node = layer.querySelector("span")?.firstChild;
      if (!node) throw new Error("Missing selectable words");
      const range = document.createRange();
      range.setStart(node, 0); range.setEnd(node, 3);
      const selection = window.getSelection();
      selection?.removeAllRanges(); selection?.addRange(range);
    });
    expect(await page.evaluate(() => window.getSelection()?.toString())).toBe("PDF");
    await select.focus();
    await page.keyboard.press("Enter");
    expect(await page.evaluate(() => window.getSelection()?.toString())).toContain("PDF geometry fixture");
  }
  const title = page.getByRole("textbox", { name: "Document title" });
  await title.fill("Local PDF");
  await title.press("Enter");
  await expect(page.getByText("Saved on this Mac")).toBeVisible();
  await page.getByRole("combobox", { name: "PDF zoom", exact: true }).selectOption("4");
  await expect(select).toBeEnabled();
  const canvas = await page.locator(".pdf-render canvas").evaluate((element) => ({ width: element.getAttribute("width"), height: element.getAttribute("height") }));
  expect(Number(canvas.width) * Number(canvas.height)).toBeLessThanOrEqual(16_777_216);
  expect(Number(canvas.width)).toBeLessThanOrEqual(8192);
  expect((await savedPdf(page)).content).toEqual(initial.content);
  await page.reload();
  await page.getByRole("button", { name: "Local PDF", exact: true }).click();
  await expect(select).toBeEnabled({ timeout: 25_000 });
  await page.getByRole("spinbutton", { name: "PDF page", exact: true }).fill("5");
  await page.getByRole("spinbutton", { name: "PDF page", exact: true }).press("Enter");
  await expect(page.locator(".textLayer")).toContainText("PDF geometry fixture");
  expect(workers.filter((url) => url.includes("pdf.worker")).length).toBeGreaterThanOrEqual(3);
  await page.setViewportSize({ width: 720, height: 520 });
  await expect(select).toBeInViewport();
  await expect(page.getByRole("button", { name: /Highlight|Add note|Export annotation/ })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});

test("rejects malformed, huge-page, too-many-page and oversized PDFs before storing a document", async ({ page }) => {
  await openWorkspace(page, "", false, true);
  for (const [name, error] of [
    ["truncated.pdf", /Invalid PDF/i], ["501-pages.pdf", /1–500 pages/], ["huge-page.pdf", /metadata.*invalid/i],
  ] satisfies [string, RegExp][]) {
    await page.getByLabel("Select an HTML, Word, or PDF file").setInputFiles(pdfFixture(name));
    await expect(page.getByRole("alert")).toContainText(error, { timeout: 25_000 });
    await page.getByRole("button", { name: "Back to chat" }).click();
  }
  await page.evaluate(() => {
    const input = document.querySelector('input[type="file"]');
    if (!(input instanceof HTMLInputElement)) throw new Error("Missing file input");
    const transfer = new DataTransfer();
    transfer.items.add(new File([new Uint8Array(50_000_001)], "oversized.pdf"));
    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await expect(page.getByRole("alert")).toContainText("50 MB");
  expect(await page.evaluate(() => sessionStorage.getItem("fixture-documents"))).toBeNull();
});

test("PDF actions and scripts stay inert and no document data enters provider calls", async ({ page }) => {
  await openWorkspace(page, "", false, true);
  const remote: string[] = [];
  const dialogs: string[] = [];
  page.on("dialog", (dialog) => { dialogs.push(dialog.message()); void dialog.dismiss(); });
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (!url.startsWith("http://127.0.0.1:14826/")) { remote.push(url); return route.abort(); }
    return route.continue();
  });
  await importPdfFixture(page, "active-content.pdf");
  await expect(page.locator(".textLayer")).toContainText("Active content must stay inert");
  await page.locator(".textLayer").click({ position: { x: 40, y: 40 } });
  await expect(page.locator(".pdf-reader a,.pdf-reader iframe,.pdf-reader form,.pdf-reader input:not([aria-label='PDF page'])")).toHaveCount(0);
  expect(await page.evaluate(() => Reflect.get(window, "__PDF_EXECUTED"))).toBeUndefined();
  expect(remote).toEqual([]);
  expect(dialogs).toEqual([]);
  expect(page.context().pages()).toHaveLength(1);
  const commands: string[] = await page.evaluate(() => JSON.parse(sessionStorage.getItem("fixture-commands") ?? "[]"));
  expect(commands).not.toContain("run_turn");
  expect(commands).not.toContain("connect_provider");
});

test("rapid PDF page and zoom changes cancel old work and closing releases its worker", async ({ page }) => {
  await openWorkspace(page, "", false, true);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await importPdfFixture(page);
  const selector = page.getByRole("combobox", { name: "PDF zoom" });
  for (const scale of ["4", "0.25", "2", "fit"]) await selector.selectOption(scale);
  for (let i = 0; i < 4; i++) await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByRole("button", { name: "Select page text", exact: true })).toBeEnabled();
  await expect(page.getByRole("document", { name: "Page 5 selectable text" })).toBeVisible();
  await expect(page.locator(".pdf-render canvas")).toHaveCount(1);
  await page.getByRole("button", { name: "Back to chat" }).click();
  await expect.poll(() => page.workers().length).toBe(0);
  await page.getByRole("button", { name: "geometry", exact: true }).click();
  await expect(page.getByRole("button", { name: "Select page text", exact: true })).toBeEnabled({ timeout: 25_000 });
  await expect(page.getByRole("document", { name: "Page 1 selectable text" })).toBeVisible();
  expect(errors).toEqual([]);
});

test("cancelling a PDF import tears down the pending worker without creating a document", async ({ page }) => {
  await openWorkspace(page, "", false, true);
  const held: import("@playwright/test").Route[] = [];
  await page.route("**/*pdf.worker*", (route) => { held.push(route); });
  await page.getByLabel("Select an HTML, Word, or PDF file").setInputFiles(pdfFixture("geometry.pdf"));
  await expect.poll(() => held.length).toBeGreaterThan(0);
  await page.getByRole("button", { name: "Back to chat" }).click();
  await Promise.all(held.map((route) => route.abort()));
  await expect(page.getByRole("complementary", { name: "Document pane" })).toHaveCount(0);
  expect(await page.evaluate(() => sessionStorage.getItem("fixture-documents"))).toBeNull();
  await expect.poll(() => page.workers().length).toBe(0);
});

test("PDF title conflicts recover as an asset-owning copy without changing either original", async ({ page }) => {
  await openWorkspace(page, "", false, true);
  await importPdfFixture(page);
  const initial = await savedPdf(page);
  await page.evaluate(() => window.dispatchEvent(new Event("external-document-save")));
  const title = page.getByRole("textbox", { name: "Document title" });
  await title.fill("My conflicting PDF"); await title.press("Enter");
  await expect(page.getByRole("alert")).toContainText("A newer saved version exists");
  await page.reload();
  await page.getByRole("button", { name: "External PDF", exact: true }).click();
  await expect(title).toHaveValue("My conflicting PDF");
  await page.getByRole("button", { name: "Save edits as copy" }).click();
  await expect(title).toHaveValue("My conflicting PDF (copy)");
  await expect(page.getByRole("button", { name: "Select page text", exact: true })).toBeEnabled({ timeout: 25_000 });
  const copies = await page.evaluate(() => {
    const documents: Record<string, LocalDocument> = JSON.parse(sessionStorage.getItem("fixture-documents") ?? "{}");
    return Object.values(documents).filter((entry) => entry.content.kind === "pdf");
  });
  expect(copies).toHaveLength(2);
  for (const copy of copies) {
    if (copy.content.kind !== "pdf") throw new Error("Expected PDF");
    expect(copy.content.original.sha256).toBe(initial.content.original.sha256);
  }
  await page.getByRole("button", { name: "External PDF", exact: true }).click();
  await expect(title).toHaveValue("External PDF");
});

test("caps PDF backing canvases before allocation and keeps fit-width usable on large pages", async ({ page }) => {
  await openWorkspace(page, "", false, true);
  await importPdfFixture(page, "large-page.pdf");
  const zoom = page.getByRole("combobox", { name: "PDF zoom" });
  await zoom.selectOption("4");
  await expect(page.getByRole("button", { name: "Select page text", exact: true })).toBeEnabled();
  const size = await page.locator(".pdf-render canvas").evaluate((canvas) => {
    if (!(canvas instanceof HTMLCanvasElement)) throw new Error("Expected canvas");
    return [canvas.width, canvas.height];
  });
  expect(size[0]).toBeLessThanOrEqual(8192);
  expect(size[1]).toBeLessThanOrEqual(8192);
  expect(size[0] * size[1]).toBeLessThanOrEqual(16_777_216);
  await expect(page.getByText("20% rendered", { exact: true })).toBeVisible();
  await zoom.selectOption("fit");
  await expect(page.getByRole("button", { name: "Select page text", exact: true })).toBeEnabled();
  const width = await page.locator(".pdf-render canvas").evaluate((canvas) => canvas.getBoundingClientRect().width);
  expect(width).toBeLessThan(600);
});
