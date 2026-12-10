import { expect, test, type Page } from "@playwright/test";

const fence = "```";
const catalogId = "urn:tnia:a2ui:chat:1";
const path = (key: string) => ({ "@path": `/${key}` });

function surface(components: unknown[], dataModel?: Record<string, number>, updates: unknown[] = []) {
  return `${fence}a2ui\n${JSON.stringify([
    { version: "1.0", createSurface: { surfaceId: "example", catalogId, dataModel } },
    { version: "1.0", updateComponents: { surfaceId: "example", components } },
    ...updates,
  ])}\n${fence}`;
}

async function openTranscript(page: Page, replies: string[], streamed?: string) {
  await page.addInitScript(({ texts, stream }) => {
    const callbacks = new Map<number, (message: unknown) => void>();
    let callbackId = 0;
    const workspace = {
      folders: [], drafts: {}, paths: {},
      connections: { codex: { model: null, models: [{ id: "test", name: "Test" }] } },
      defaultProvider: "codex", view: { chatId: "test", collapsedFolders: [], sidebar: true },
      chats: [{
        id: "test", title: "Interest calculator", provider: "codex", model: null,
        sessionId: null, folderId: null, workingDirectory: null,
        messages: texts.map((text) => ({ role: "assistant", text })),
      }],
    };
    Object.assign(globalThis, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        transformCallback(callback: (message: unknown) => void) {
          callbacks.set(++callbackId, callback);
          return callbackId;
        },
        unregisterCallback(id: number) { callbacks.delete(id); },
        async invoke(command: string, args: { revision: number; events: { id: number } }) {
          if (command === "load_workspace") return { revision: 0, workspace };
          if (command === "save_workspace") return args.revision + 1;
          if (command === "run_turn" && stream) {
            const callback = callbacks.get(args.events.id);
            callback?.({ index: 0, message: { kind: "text", text: stream } });
            await new Promise((resolve) => window.addEventListener("finish-test-turn", resolve, { once: true }));
            callback?.({ index: 1, end: true });
            return { text: stream, sessionId: "native-test", notice: null };
          }
          throw new Error(`Unexpected desktop command: ${command}`);
        },
      },
    });
  }, { texts: replies, stream: streamed });
  await page.goto("/");
}

function interest(compound: boolean) {
  const sliders = [
    { id: "principal", component: "Slider", label: "Starting amount", min: 0, max: 10000, step: 100, value: path("principal") },
    { id: "rate", component: "Slider", label: "Annual rate (%)", min: 0, max: 20, step: 0.5, value: path("rate") },
    { id: "years", component: "Slider", label: "Time (years)", min: 0, max: 30, value: path("years") },
  ];
  const args = {
    principal: path("principal"), annualRate: path("rate"), years: path("years"),
    ...(compound ? { periods: path("periods") } : {}),
  };
  if (compound) sliders.push({
    id: "periods", component: "Slider", label: "Periods per year", min: 1, max: 12, step: 1, value: path("periods"),
  });
  return surface([
    { id: "root", component: "Column", children: [...sliders.map(({ id }) => id), "result"] },
    ...sliders,
    { id: "result", component: "Text", text: { "@call": compound ? "compoundInterest" : "simpleInterest", args } },
  ], { principal: compound ? 3400 : 3800, rate: compound ? 12.5 : 10, years: compound ? 3 : 11, periods: 12 });
}

test("renders Markdown around a saved preview and keeps model HTML inert", async ({ page }) => {
  const preview = surface([{ id: "root", component: "Text", text: "Chart details" }]);
  await openTranscript(page, [`## Simple interest\n\n**Interest** = \`P × r × t\`.\n\n${preview}\n\n- First item\n- Second item\n\n`
    + `${fence}js\nconst years = 3;\n${fence}\n\n<img src="https://example.com/image.png" onerror="alert(1)">\n\n[Unsafe](javascript:alert%281%29)`]);
  const transcript = page.getByRole("log");
  await expect(transcript.getByRole("heading", { name: "Simple interest" })).toBeVisible();
  await expect(transcript.locator("strong")).toHaveText("Interest");
  await expect(transcript.getByText("Chart details")).toBeVisible();
  await expect(transcript.getByRole("listitem")).toHaveCount(2);
  await expect(transcript.locator("pre code")).toHaveText("const years = 3;\n");
  await expect(transcript.locator("img, a")).toHaveCount(0);
  await page.reload();
  await expect(transcript.getByRole("heading", { name: "Simple interest" })).toBeVisible();
});

test("interest and ending balance recompute from every slider, independently per surface", async ({ page }) => {
  const unexpected: string[] = [];
  page.on("pageerror", (error) => unexpected.push(error.message));
  await openTranscript(page, [interest(false), interest(true)]);
  const simple = page.locator(".a2ui-surface").nth(0);
  const compound = page.locator(".a2ui-surface").nth(1);
  await expect(simple.getByText("Interest: $4,180.00 · Ending balance: $7,980.00")).toBeVisible();
  await expect(compound.getByText("Interest: $1,537.38 · Ending balance: $4,937.38")).toBeVisible();
  await simple.getByRole("slider", { name: "Starting amount" }).press("ArrowRight");
  await expect(simple.getByText("Interest: $4,290.00 · Ending balance: $8,190.00")).toBeVisible();
  await simple.getByRole("slider", { name: "Annual rate (%)" }).press("Home");
  await expect(simple.getByText("Interest: $0.00 · Ending balance: $3,900.00")).toBeVisible();
  await simple.getByRole("slider", { name: "Annual rate (%)" }).press("ArrowRight");
  await simple.getByRole("slider", { name: "Time (years)" }).press("ArrowRight");
  await expect(simple.getByText("Interest: $234.00 · Ending balance: $4,134.00")).toBeVisible();
  await expect(compound.getByText("Interest: $1,537.38 · Ending balance: $4,937.38")).toBeVisible();
  await compound.getByRole("slider", { name: "Periods per year" }).press("Home");
  await expect(compound.getByText("Interest: $1,441.02 · Ending balance: $4,841.02")).toBeVisible();

  const principal = compound.getByRole("slider", { name: "Starting amount" });
  await principal.scrollIntoViewIfNeeded();
  const track = await principal.boundingBox();
  if (!track) throw new Error("Expected a visible slider track");
  const y = track.y + track.height / 2;
  await page.mouse.move(track.x + track.width * 0.34, y);
  await page.mouse.down();
  await page.mouse.move(track.x + track.width * 0.62, y, { steps: 8 });
  await page.mouse.up();
  const changedPrincipal = Number(await principal.inputValue());
  expect(changedPrincipal).toBeGreaterThan(3400);

  await compound.getByRole("slider", { name: "Annual rate (%)" }).press("ArrowRight");
  await compound.getByRole("slider", { name: "Time (years)" }).press("ArrowRight");
  const ending = changedPrincipal * 1.13 ** 4;
  const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
  await expect(compound.getByText(`Interest: ${usd.format(ending - changedPrincipal)} · Ending balance: ${usd.format(ending)}`)).toBeVisible();
  await expect(simple.getByText("Interest: $234.00 · Ending balance: $4,134.00")).toBeVisible();
  expect(unexpected).toEqual([]);
});

test("a bound calculation handles zero and recovers when its input changes", async ({ page }) => {
  const preview = surface([
    { id: "root", component: "Column", children: ["divisor", "result"] },
    { id: "divisor", component: "Slider", label: "Divisor", min: 0, max: 5, value: path("divisor") },
    { id: "result", component: "Text", text: {
      "@call": "formatNumber",
      args: { label: "Result", value: { "@call": "divide", args: { left: 12, right: path("divisor") } } },
    } },
  ], undefined, [{ version: "1.0", updateDataModel: { surfaceId: "example", value: { divisor: 0 } } }]);
  const invalid = surface([{
    id: "root", component: "Text", text: { "@call": "unknownFunction", args: { value: 15 } },
  }]);
  await openTranscript(page, [preview, `Before invalid preview\n\n${invalid}\n\nAfter invalid preview`]);
  await expect(page.getByText("No result for these inputs.")).toBeVisible();
  await page.getByRole("slider", { name: "Divisor" }).press("ArrowRight");
  await expect(page.getByText("Result: 12")).toBeVisible();
  await expect(page.getByText("This interactive preview could not be displayed.")).toBeVisible();
  await expect(page.getByText("After invalid preview")).toBeVisible();
});

test("renders Markdown while streaming and mounts the calculator when the reply finishes", async ({ page }) => {
  await openTranscript(page, [], `**Simple interest**\n\n${interest(false)}`);
  await page.getByRole("textbox", { name: "Message" }).fill("Give me a simple interest calculator");
  await page.getByRole("button", { name: "Send message" }).click();
  const transcript = page.getByRole("log");
  await expect(transcript.locator("strong")).toHaveText("Simple interest");
  await expect(transcript.getByText("Preparing interactive preview…")).toBeVisible();
  await expect(transcript.getByRole("slider")).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event("finish-test-turn")));
  await expect(transcript.getByRole("slider")).toHaveCount(3);
  await expect(transcript.locator("strong")).toHaveCount(1);
  await expect(transcript.getByText("Interest: $4,180.00 · Ending balance: $7,980.00")).toBeVisible();
});
