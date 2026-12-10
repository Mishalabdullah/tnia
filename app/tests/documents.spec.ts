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

async function openWorkspace(page: Page, response = "", connected = true) {
  await page.addInitScript(({ response, connected }) => {
    type FixtureDocument = LocalDocument & { origin?: ArtifactOrigin };
    type Args = {
      id: string; revision: number; title: string; content: DocumentContent; workspace: unknown;
      document: { id: string; title: string; content: DocumentContent; origin?: ArtifactOrigin };
      events: { id: number }; request: { prompt: string };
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
              const revision = args.revision + 1;
              sessionStorage.setItem("fixture-workspace", JSON.stringify({ revision, workspace: args.workspace }));
              return revision;
            }
            case "list_documents":
              return Object.values(documents).map((item) => item.summary).reverse();
            case "open_document":
              return withRecovery(documents[args.id]);
            case "create_document": {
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
  await page.goto("/");
  await expect(page.getByRole("button", { name: "New HTML" })).toBeEnabled();
}

test("creates, renames, previews and reopens an editable local HTML document", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openWorkspace(page);
  const outbound: string[] = [];
  await page.route("https://tnia-preview-probe.invalid/**", (route) => {
    outbound.push(route.request().url());
    return route.abort();
  });
  await page.getByRole("button", { name: "New HTML" }).click();
  const title = page.getByRole("textbox", { name: "Document title" });
  await title.fill("Release notes");
  await title.press("Enter");
  const source = page.getByRole("textbox", { name: "HTML source" });
  const code = '<h1 style="text-align: center">Hello &amp; goodbye</h1><p>Static text</p>'
    + '<script>document.body.textContent = "Script ran";</script>'
    + '<img src="https://tnia-preview-probe.invalid/image"><a href="https://tnia-preview-probe.invalid/">Link text</a>';
  await source.fill(code);
  await expect(page.getByRole("button", { name: "Release notes" })).toBeVisible();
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
  await expect(page.getByRole("button", { name: "New HTML" })).toBeFocused();
  await page.reload();
  await page.getByRole("button", { name: "Release notes" }).click();
  await expect(source).toHaveValue(code);
});

test("recovers a backed-up draft after a write failure and reload", async ({ page }) => {
  await openWorkspace(page);
  await page.getByRole("button", { name: "New HTML" }).click();
  const source = page.getByRole("textbox", { name: "HTML source" });
  await expect(source).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("fail-save")));
  await source.fill("<p>Keep my draft</p>");
  await expect(page.getByRole("alert")).toContainText("SQLite temporarily unavailable");
  await page.getByRole("button", { name: "Back to chat" }).click();
  await page.getByRole("button", { name: "Untitled HTML" }).click();
  await expect(source).toHaveValue("<p>Keep my draft</p>");
  await page.reload();
  await page.getByRole("button", { name: "Untitled HTML" }).click();
  await expect(source).toHaveValue("<p>Keep my draft</p>");
  await expect(page.getByText("Recovered draft", { exact: true })).toBeVisible();
  await source.fill("<p>Latest recovered draft</p>");
  await expect(page.getByText("Recovered draft", { exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Untitled HTML" }).click();
  await expect(source).toHaveValue("<p>Latest recovered draft</p>");
  await page.getByRole("button", { name: "Retry save" }).click();
  await expect(page.getByText("Saved on this Mac")).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Untitled HTML" }).click();
  await expect(source).toHaveValue("<p>Latest recovered draft</p>");
});

test("warns when draft staging fails and retries without losing the visible edits", async ({ page }) => {
  await openWorkspace(page);
  await page.getByRole("button", { name: "New HTML" }).click();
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
  await page.getByRole("button", { name: "Untitled HTML" }).click();
  await expect(source).toHaveValue("<p>Not yet backed up</p>");
  await page.getByRole("button", { name: "Retry save" }).click();
  await expect(page.getByText("Saved on this Mac")).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Untitled HTML" }).click();
  await expect(source).toHaveValue("<p>Not yet backed up</p>");
});

test("preserves the newer saved version and lets a recovered conflict become a copy", async ({ page }) => {
  await openWorkspace(page);
  await page.getByRole("button", { name: "New HTML" }).click();
  const source = page.getByRole("textbox", { name: "HTML source" });
  await expect(source).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("external-document-save")));
  await source.fill("<p>Local conflicting edit</p>");
  await expect(page.getByRole("alert")).toContainText("A newer saved version exists");
  await page.reload();
  await page.getByRole("button", { name: "Untitled HTML", exact: true }).click();
  await expect(source).toHaveValue("<p>Local conflicting edit</p>");
  await expect(page.getByRole("button", { name: "Retry save" })).toHaveCount(0);
  await page.getByRole("button", { name: "Save edits as copy" }).click();
  await expect(page.getByRole("textbox", { name: "Document title" })).toHaveValue("Untitled HTML (copy)");
  await expect(source).toHaveValue("<p>Local conflicting edit</p>");
  await page.getByRole("button", { name: "Untitled HTML", exact: true }).click();
  await expect(source).toHaveValue("<p>External winner</p>");
});

test("opens only valid completed offers explicitly and reuses the edited artifact", async ({ page }) => {
  await openWorkspace(page, offer);
  const message = page.getByRole("textbox", { name: "Message" });
  await message.fill("Make a page");
  await message.press("Enter");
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
  await expect(page.getByRole("button", { name: "Launch page", exact: true })).toHaveCount(1);

  await page.getByRole("button", { name: "Back to chat" }).click();
  await message.fill("Continue");
  await message.press("Enter");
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
  await message.press("Enter");
  await expect(page.getByText("Preparing artifact…").first()).toBeVisible();
  await page.getByRole("button", { name: "Stop response" }).click();
  await page.evaluate(() => window.dispatchEvent(new Event("finish-turn")));
  await expect(page.getByText("Response stopped.", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Open HTML artifact/ })).toHaveCount(0);
});

test("imports only explicitly chosen, bounded UTF-8 HTML", async ({ page }) => {
  await openWorkspace(page);
  const picker = page.getByLabel("Select an HTML, Word, or PDF file");
  await picker.setInputFiles({ name: "oversize.html", mimeType: "text/html", buffer: Buffer.alloc(256 * 1024 + 1) });
  await expect(page.getByRole("alert")).toContainText("256 KiB");
  await page.getByRole("button", { name: "Back to chat" }).click();
  await picker.setInputFiles({ name: "imported.html", mimeType: "text/html", buffer: Buffer.from("  <h1>Café</h1>\n\n") });
  await expect(page.getByRole("textbox", { name: "Document title" })).toHaveValue("imported");
  await expect(page.getByRole("textbox", { name: "HTML source" })).toHaveValue("  <h1>Café</h1>\n\n");
});

test("creates, formats, saves and reopens a Word draft without a provider", async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 520 });
  await openWorkspace(page, "", false);
  await page.getByRole("button", { name: "New Word" }).click();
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
  await page.getByRole("button", { name: "Local report", exact: true }).click();
  await expect(title).toHaveValue("Local report");
  await expect(body.locator("strong")).toHaveText("Bold draft");
});

test("imports a Word package, edits it, exports real DOCX and imports the copy", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openWorkspace(page, "", false);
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
  await page.getByRole("button", { name: "New HTML" }).click();
  const source = page.getByRole("textbox", { name: "HTML source" });
  await expect(source).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event("fail-save")));
  await source.fill("<p>Abandoned edit</p>");
  await expect(page.getByRole("alert")).toContainText("backed up on this Mac");
  await page.reload();
  await page.getByRole("button", { name: "Untitled HTML", exact: true }).click();
  await page.getByRole("button", { name: "Discard draft…" }).click();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(source).toHaveValue("<p>Abandoned edit</p>");
  await page.getByRole("button", { name: "Discard draft…" }).click();
  await page.getByRole("button", { name: "Discard edits", exact: true }).click();
  await expect(source).toHaveValue(/Start writing here/);
  await expect(page.getByText("Saved on this Mac")).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Untitled HTML", exact: true }).click();
  await expect(source).toHaveValue(/Start writing here/);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("recovers Word rich text after a failed autosave and saves it on explicit retry", async ({ page }) => {
  await openWorkspace(page, "", false);
  await page.getByRole("button", { name: "New Word" }).click();
  const body = page.getByRole("textbox", { name: "Word document body" });
  await expect(body).toBeVisible();
  await body.click();
  await page.getByRole("button", { name: "Italic", exact: true }).click();
  await page.evaluate(() => window.dispatchEvent(new Event("fail-save")));
  await page.keyboard.insertText("Recover this emphasis");
  await expect(page.getByRole("alert")).toContainText("backed up on this Mac");
  await page.reload();
  await page.getByRole("button", { name: "Untitled Word document", exact: true }).click();
  await expect(body.locator("em")).toHaveText("Recover this emphasis");
  await expect(page.getByText("Recovered draft", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Retry save" }).click();
  await expect(page.getByText("Saved on this Mac")).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Untitled Word document", exact: true }).click();
  await expect(body.locator("em")).toHaveText("Recover this emphasis");
});

test("rejects invalid rich-text changes instead of showing unsaved content as saved", async ({ page }) => {
  await openWorkspace(page, "", false);
  await page.getByRole("button", { name: "New Word" }).click();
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
  await page.getByRole("button", { name: "Untitled Word document", exact: true }).click();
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
  await message.press("Enter");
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
  await message.press("Enter");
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
  await openWorkspace(page, "", false);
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
  await openWorkspace(page, "", false);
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
  await openWorkspace(page, "", false);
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
  await openWorkspace(page, "", false);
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
  await openWorkspace(page, "", false);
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
  await openWorkspace(page, "", false);
  const remote: string[] = [];
  const dialogs: string[] = [];
  page.on("dialog", (dialog) => { dialogs.push(dialog.message()); void dialog.dismiss(); });
  await page.route("**/*", (route) => {
    const url = route.request().url();
    if (!url.startsWith("http://127.0.0.1:14825/")) { remote.push(url); return route.abort(); }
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
  await openWorkspace(page, "", false);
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
  await openWorkspace(page, "", false);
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
  await openWorkspace(page, "", false);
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
  await openWorkspace(page, "", false);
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
