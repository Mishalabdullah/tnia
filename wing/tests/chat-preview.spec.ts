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

async function openTranscript(
  page: Page, replies: string[], streamed?: string, savedModel: string | null = null,
  failureNotice: string | null = null,
) {
  await page.addInitScript(({ texts, stream, savedModel, notice }) => {
    const callbacks = new Map<number, (message: unknown) => void>();
    let callbackId = 0;
    const workspace = {
      folders: [{ id: "research", name: "Research", parentId: null, icon: "folder" }],
      drafts: {}, paths: {},
      connections: { codex: { model: null, models: [
        { id: "test", name: "Test standard" }, { id: "test-fast", name: "Test fast" },
        { id: "very-long-organization-model-identifier-for-a-sanitized-layout-check", name: "Experimental model with a deliberately long display name" },
      ] } },
      defaultProvider: "codex", view: { chatId: "test", collapsedFolders: ["research"], sidebar: true },
      chats: [{
        id: "test", title: "Interest calculator", provider: "codex", model: savedModel,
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
        async invoke(command: string, args: { revision: number; events: { id: number }; request: { autoMemory: boolean; responseStyle: string } }) {
          if (command === "load_workspace") return { revision: 0, workspace };
          if (command === "save_workspace") return args.revision + 1;
          if (command === "stop_turn") return null;
          if (command === "run_turn" && stream) {
            sessionStorage.setItem("sent-style", args.request.responseStyle);
            const callback = callbacks.get(args.events.id);
            callback?.({ index: 0, message: { kind: "text", text: stream } });
            let text = stream;
            let index = 1;
            const append = (event: Event) => {
              if (!(event instanceof CustomEvent) || typeof event.detail !== "string") return;
              text += event.detail;
              callback?.({ index: index++, message: { kind: "text", text: event.detail } });
            };
            window.addEventListener("append-test-turn", append);
            await new Promise((resolve) => window.addEventListener("finish-test-turn", resolve, { once: true }));
            window.removeEventListener("append-test-turn", append);
            callback?.({ index, end: true });
            return { text, sessionId: "native-test", notice,
              memoryChanged: !notice && args.request.autoMemory && stream === "Metric units it is." };
          }
          throw new Error(`Unexpected desktop command: ${command}`);
        },
      },
    });
  }, { texts: replies, stream: streamed, savedModel, notice: failureNotice });
  await page.goto("/");
}

test("the next chat turn carries the selected response style", async ({ page }) => {
  await openTranscript(page, [], "Hello there.");
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await page.getByRole("tab", { name: "Response style" }).click();
  await page.getByRole("radio", { name: "Casual" }).check();
  await page.keyboard.press("Escape");
  const editor = page.getByRole("textbox", { name: "Message" });
  await editor.fill("Hi");
  await editor.press("Enter");
  await expect(page.getByText("Hello there.")).toBeVisible();
  expect(await page.evaluate(() => sessionStorage.getItem("sent-style"))).toBe("casual");
  await page.evaluate(() => window.dispatchEvent(new Event("finish-test-turn")));
});

test("memory confirmation appears only after a successful write", async ({ page }) => {
  await openTranscript(page, [], "Metric units it is.");
  const editor = page.getByRole("textbox", { name: "Message" });
  await editor.fill("I prefer metric units.");
  await editor.press("Enter");
  await expect(page.getByText("Metric units it is.")).toBeVisible();
  await expect(page.getByText(/Memory updated/)).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event("finish-test-turn")));
  await expect(page.getByText(/Memory updated/)).toBeVisible();
});

test("failed automatic memory save keeps the completed answer and shows a safe notice", async ({ page }) => {
  const notice = "Your answer is shown, but Wing couldn't save memory updates. Review your memories in Settings → Memory.";
  await openTranscript(page, [], "Completed answer.", null, notice);
  const editor = page.getByRole("textbox", { name: "Message" });
  await editor.fill("Remember this.");
  await editor.press("Enter");
  await expect(page.getByText("Completed answer.")).toBeVisible();
  await expect(page.getByText(notice)).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event("finish-test-turn")));
  await expect(page.getByText(notice)).toBeVisible();
  await expect(page.getByText("Completed answer.")).toBeVisible();
  await expect(page.getByText(/Memory updated/)).toHaveCount(0);
});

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

test("copies the response source and individual Markdown and code blocks", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", {
    value: { writeText: async (text: string) => { document.body.dataset.copied = text; } },
  }));
  const reply = "**Example**\n\n```md\n# Heading\n```\n\n```ts\n  x < y && z\n```";
  await openTranscript(page, [reply]);
  for (const [name, expected] of [["Copy response", reply], ["Copy Markdown", "# Heading\n"], ["Copy code", "  x < y && z\n"]]) {
    await page.getByRole("button", { name, exact: true }).click();
    await expect(page.locator("body")).toHaveAttribute("data-copied", expected);
  }
});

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

test("renders display and inline equations while preserving prices and code", async ({ page }) => {
  await openTranscript(page, [
    String.raw`Standard error:
\[
SE=\sqrt{\frac{8^2}{25}+\frac{7^2}{25}}\approx2.126
\]
Critical values: \(\pm1.96\).` + "\n\n$x_1$ and $$y^2$$\n\n$10 and $20. `\\(raw\\)`",
  ]);
  const log = page.getByRole("log");
  await expect(log.locator(".katex-display")).toHaveCount(2);
  await expect(log.locator(".katex")).toHaveCount(4);
  await expect(log.locator(".katex-error")).toHaveCount(0);
  await expect(log.locator("code")).toHaveText("\\(raw\\)");
  await expect(log).toContainText("$10 and $20");
});

test("wide Markdown tables keep amounts intact and scroll horizontally by keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await openTranscript(page, [
    "| Category | Monthly | Annual | Share | Priority | Notes |\n"
    + "| --- | ---: | ---: | ---: | --- | --- |\n"
    + "| Housing | $400 | $4,800 | 40% | Essential | Fixed baseline cost |\n"
    + "| Transportation | $150 | $1,800 | 15% | Flexible | Includes maintenance and occasional repairs |",
  ]);
  const scroll = page.getByRole("region", { name: "Scrollable table" });
  const measure = () => scroll.evaluate((element) => ({
    left: element.scrollLeft,
    overflow: element.scrollWidth - element.clientWidth,
    pageOverflow: document.documentElement.scrollWidth - window.innerWidth,
  }));
  await expect(scroll.getByRole("table")).toBeInViewport();
  expect((await measure()).overflow).toBe(0);

  await page.setViewportSize({ width: 720, height: 520 });
  await expect.poll(async () => (await measure()).overflow).toBeGreaterThan(0);
  for (const value of ["$4,800", "Transportation", "Essential"]) {
    const cell = scroll.getByRole("cell", { name: value, exact: true });
    await expect(cell).toBeAttached();
    expect(await cell.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return range.getClientRects().length;
    })).toBe(1);
  }
  await scroll.press("ArrowRight");
  await expect(scroll).toBeFocused();
  await expect.poll(async () => (await measure()).left).toBeGreaterThan(0);
  expect((await measure()).pageOverflow).toBe(0);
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

test("streaming follows the latest reply until the reader scrolls back", async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 520 });
  const history = Array.from({ length: 20 }, (_, index) => `Saved detail ${index + 1}`);
  await openTranscript(page, history, "**Starting the reply**");
  const viewport = page.getByRole("region", { name: "Conversation history" });
  const jump = page.getByRole("button", { name: "Jump to latest" });
  const first = viewport.getByText(history[0], { exact: true });
  await expect(viewport.getByText(history[19])).toBeInViewport();
  await expect(jump).toBeHidden();
  const followingViewport = await viewport.boundingBox();
  if (!followingViewport) throw new Error("Expected the conversation history to be visible");

  const composer = page.getByRole("textbox", { name: "Message" });
  await composer.fill("Summarize the details.");
  await page.getByRole("button", { name: "Send message" }).click();
  await expect(viewport.getByText("Starting the reply")).toBeInViewport();

  await viewport.evaluate((element) => { element.scrollTop = 0; });
  await expect(first).toBeInViewport();
  await expect(jump).toBeVisible();
  expect(await viewport.boundingBox()).toEqual(followingViewport);
  expect((await jump.boundingBox())?.y).toBeGreaterThanOrEqual(followingViewport.y + followingViewport.height);
  const growth = Array.from({ length: 18 }, (_, index) => `\n\nAn additional point ${index + 1}.`).join("");
  await page.evaluate((detail) => window.dispatchEvent(new CustomEvent("append-test-turn", { detail })), growth);
  const endOfGrowth = viewport.getByText("An additional point 18.");
  await expect(endOfGrowth).toBeAttached();
  await expect(first).toBeInViewport();
  await expect(endOfGrowth).not.toBeInViewport();

  await jump.press("Enter");
  await expect(viewport).toBeFocused();
  await expect(endOfGrowth).toBeInViewport();
  await expect(jump).toBeHidden();

  await page.evaluate(() => window.dispatchEvent(new CustomEvent("append-test-turn", { detail: "\n\nEnd of the reply." })));
  await expect(viewport.getByText("End of the reply.")).toBeInViewport();
  await page.evaluate(() => window.dispatchEvent(new Event("finish-test-turn")));
  await expect(page.getByRole("button", { name: "Send message" })).toBeVisible();
  await expect(viewport.getByText("End of the reply.")).toBeInViewport();
});

test("keeps model selection and icon-only attachments in the composer without a workspace header", async ({ page }, testInfo) => {
  await openTranscript(page, ["Saved reply"]);
  for (const size of [{ width: 1200, height: 800 }, { width: 720, height: 520 }]) {
    await page.setViewportSize(size);
    await expect(page.locator(".topbar")).toHaveCount(0);
    const composer = page.locator("form.composer");
    const attach = composer.getByRole("button", { name: "Attach", exact: true });
    await expect(attach).toBeInViewport();
    await expect(attach).toHaveText("");
    await expect(attach.locator("svg")).toHaveCount(1);
    const model = composer.getByRole("button", { name: /^Chat model:/ });
    await expect(model).toBeInViewport();
    await model.click();
    const menu = page.locator("#chat-model-menu");
    await expect(page.getByRole("searchbox", { name: "Search models" })).toBeFocused();
    await expect(menu).toBeInViewport({ ratio: 1 });
    const bounds = await menu.boundingBox();
    const composerBounds = await composer.boundingBox();
    expect(bounds).not.toBeNull();
    expect(composerBounds).not.toBeNull();
    if (bounds && composerBounds) expect(bounds.y + bounds.height).toBeLessThan(composerBounds.y);
    await page.screenshot({ path: testInfo.outputPath(`composer-${size.width}.png`) });
    await page.keyboard.press("Escape");
    await expect(model).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
});

test("recovers an unavailable model using the keyboard", async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 520 });
  await openTranscript(page, ["Saved reply"], undefined, "retired-model");
  const editor = page.getByRole("textbox", { name: "Message" });
  const model = page.getByRole("button", { name: "Chat model: retired-model" });
  const search = page.getByRole("searchbox", { name: "Search models" });
  await editor.fill("Follow-up");
  await expect(page.getByRole("button", { name: "Send message" })).toBeDisabled();
  await page.getByRole("button", { name: "Choose a model" }).press("Enter");
  await expect(search).toBeFocused();
  const longName = "Experimental model with a deliberately long display name";
  const longOption = page.getByRole("button", { name: new RegExp(longName) });
  const displayName = longOption.getByText(longName);
  await expect(displayName).toBeInViewport({ ratio: 1 });
  expect(await displayName.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
  await search.fill("test");
  const standard = page.getByRole("button", { name: "Test standard test" });
  const fast = page.getByRole("button", { name: "Test fast test-fast" });
  await search.press("ArrowDown");
  await expect(standard).toBeFocused();
  await standard.press("ArrowDown");
  await expect(fast).toBeFocused();
  await fast.press("Escape");
  await expect(model).toBeFocused();
  await expect(search).toBeHidden();
  await model.press("Enter");
  await search.fill("fast");
  await search.press("ArrowDown");
  await fast.press("Enter");
  await expect(page.getByRole("button", { name: "Chat model: Test fast" })).toBeVisible();
  await expect(editor).toBeFocused();
  await expect(editor).toHaveValue("Follow-up");
  await expect(page.getByRole("button", { name: "Send message" })).toBeEnabled();
});

test("keyboard focus follows the moved chat and the reciprocal sidebar controls", async ({ browserName, page }) => {
  await page.setViewportSize({ width: 720, height: 520 });
  await openTranscript(page, ["Saved reply"]);
  const move = page.getByRole("button", { name: "Move chat: Interest calculator", exact: true });
  await move.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Move chat" });
  await dialog.getByRole("combobox", { name: "Destination" }).selectOption("research");
  await dialog.getByRole("button", { name: "Move chat", exact: true }).press("Enter");
  const folder = page.getByRole("list", { name: "Contents of Research" });
  await expect(folder.getByRole("button", { name: "Interest calculator", exact: true })).toBeFocused();
  await page.keyboard.press(browserName === "webkit" ? "Alt+Tab" : "Tab");
  await expect(move).toBeFocused();

  const hide = page.getByRole("button", { name: "Hide sidebar" });
  const show = page.getByRole("button", { name: "Show sidebar" });
  await hide.press("Enter");
  await expect(show).toBeFocused();
  await show.press("Enter");
  await expect(hide).toBeFocused();
});

test("returns focus from Stop to the composer only when Stop retained focus", async ({ page }) => {
  await openTranscript(page, ["Saved reply"], "A partial reply");
  const editor = page.getByRole("textbox", { name: "Message" });
  const stop = page.getByRole("button", { name: "Stop response" });
  const history = page.getByRole("region", { name: "Conversation history" });
  for (const moveFocus of [false, true]) {
    await editor.fill("Continue");
    await expect(page.getByRole("button", { name: "Send message" })).toBeEnabled();
    await page.getByRole("button", { name: "Send message" }).click();
    await expect(history.getByText("A partial reply").last()).toBeVisible();
    await expect(page.getByText("Codex is responding…")).toBeVisible();
    await stop.press("Enter");
    await expect(page.getByText("Stopping response…", { exact: true })).toBeVisible();
    await expect(stop).toBeFocused();
    if (moveFocus) await history.focus();
    await page.evaluate(() => window.dispatchEvent(new Event("finish-test-turn")));
    await expect(stop).toBeHidden();
    await expect(moveFocus ? history : editor).toBeFocused();
  }
});

test("slider feedback formats values, fills the track, and updates only dependent results", async ({ page }) => {
  const preview = surface([
    { id: "root", component: "Column", children: ["budget", "months", "budgetResult", "monthsResult"] },
    { id: "budget", component: "Slider", label: "Budget", min: 0, max: 20000, step: 500, value: path("budget") },
    { id: "months", component: "Slider", label: "Months", min: 1, max: 24, step: 1, value: path("months") },
    { id: "budgetResult", component: "Text", text: { "@call": "formatNumber", args: { value: path("budget"), label: "Budget" } } },
    { id: "monthsResult", component: "Text", text: { "@call": "formatNumber", args: { value: path("months"), label: "Months" } } },
  ], { budget: 10000, months: 12 });
  await openTranscript(page, [preview]);
  const surfaceView = page.locator(".a2ui-surface");
  const budget = surfaceView.getByRole("slider", { name: "Budget" });
  const months = surfaceView.getByRole("slider", { name: "Months" });
  const budgetControl = surfaceView.locator(".a2ui-slider").nth(0);
  const fill = (slider: typeof budget) => slider.evaluate((element) => (element as HTMLElement).style.getPropertyValue("--a2ui-fill"));

  await expect(budget).toHaveAttribute("aria-valuetext", "10,000");
  await expect(budget).toHaveValue("10000");
  expect(await fill(budget)).toBe("50%");
  await expect(budgetControl.locator("output")).toHaveText("10,000");
  await expect(budgetControl.locator(".a2ui-slider-range span")).toHaveText(["0", "20,000"]);
  await expect(surfaceView.getByText("Budget: 10,000", { exact: true })).toBeVisible();
  await expect(surfaceView.getByText("Months: 12", { exact: true })).toBeVisible();

  await budget.press("ArrowRight");
  await expect(budget).toHaveAttribute("aria-valuetext", "10,500");
  await expect(budgetControl.locator("output")).toHaveText("10,500");
  await expect(surfaceView.getByText("Budget: 10,500", { exact: true })).toBeVisible();
  expect(await fill(budget)).toBe("52.5%");
  await expect(months).toHaveAttribute("aria-valuetext", "12");
  await expect(surfaceView.getByText("Months: 12", { exact: true })).toBeVisible();

  await budget.press("End");
  await expect(budget).toHaveAttribute("aria-valuetext", "20,000");
  await expect(surfaceView.getByText("Budget: 20,000", { exact: true })).toBeVisible();
  expect(await fill(budget)).toBe("100%");

  await months.press("Home");
  await expect(months).toHaveAttribute("aria-valuetext", "1");
  await expect(surfaceView.getByText("Months: 1", { exact: true })).toBeVisible();
  await expect(surfaceView.getByText("Budget: 20,000", { exact: true })).toBeVisible();
  expect(await fill(months)).toBe("0%");
});

test("bar and pie charts format values and expose readable summaries", async ({ page }) => {
  const preview = surface([
    { id: "root", component: "Column", children: ["bars", "pie"] },
    { id: "bars", component: "BarChart", title: "Monthly costs", points: [
      { label: "Rent", value: 2400 }, { label: "Food", value: 650 }, { label: "Travel", value: 12500 },
    ] },
    { id: "pie", component: "PieChart", title: "Budget share", points: [
      { label: "Housing", value: 50 }, { label: "Food", value: 30 }, { label: "Other", value: 20 },
    ] },
  ]);
  await openTranscript(page, [preview]);
  const bars = page.getByRole("figure", { name: "Monthly costs" });
  await expect(bars).toBeVisible();
  await expect(bars.getByRole("listitem")).toHaveCount(3);
  await expect(bars.getByText("12,500", { exact: true })).toBeVisible();
  await expect(bars.getByText("2,400", { exact: true })).toBeVisible();
  const barWidths = await bars.locator(".a2ui-bar").evaluateAll((elements) =>
    elements.map((element) => parseFloat((element as HTMLElement).style.width)));
  expect(barWidths[0]).toBeCloseTo(19.2, 3);
  expect(barWidths[1]).toBeCloseTo(5.2, 3);
  expect(barWidths[2]).toBe(100);
  const titleId = await bars.locator("figcaption").getAttribute("id");
  expect(titleId).toBeTruthy();
  await expect(bars).toHaveAttribute("aria-labelledby", titleId ?? "");

  const pie = page.getByRole("figure", { name: "Budget share" });
  await expect(pie).toBeVisible();
  await expect(pie.locator(".a2ui-chart-total")).toHaveText("Total 100");
  await expect(pie.getByRole("listitem")).toHaveCount(3);
  await expect(pie.locator(".a2ui-chart-value").nth(0)).toHaveText("50 (50%)");
  await expect(pie.locator(".a2ui-chart-value").nth(1)).toHaveText("30 (30%)");
  await expect(pie.locator(".a2ui-chart-value").nth(2)).toHaveText("20 (20%)");
  await expect(pie.getByRole("img", { name: "Budget share: Housing 50%, Food 30%, Other 20%" })).toBeVisible();
  const gradient = await pie.locator(".a2ui-pie").evaluate((element) => (element as HTMLElement).style.backgroundImage);
  expect(gradient).toContain("conic-gradient");
});

test("streaming previews show a pending status chip and swap to sliders when finished", async ({ page }) => {
  await openTranscript(page, [], `**Simple interest**\n\n${interest(false)}`);
  await page.getByRole("textbox", { name: "Message" }).fill("Give me a simple interest calculator");
  await page.getByRole("button", { name: "Send message" }).click();
  const transcript = page.getByRole("log");
  const pending = transcript.locator(".a2ui-pending");
  await expect(pending).toBeVisible();
  await expect(pending).toHaveAttribute("role", "status");
  await expect(pending).toContainText("Preparing interactive preview…");
  await expect(pending.locator(".a2ui-spinner")).toHaveCount(1);
  await expect(transcript.getByRole("slider")).toHaveCount(0);

  await page.evaluate(() => window.dispatchEvent(new Event("finish-test-turn")));
  await expect(pending).toHaveCount(0);
  await expect(transcript.getByRole("slider")).toHaveCount(3);
  await expect(transcript.getByText("Interest: $4,180.00 · Ending balance: $7,980.00")).toBeVisible();
  await expect(transcript.locator(".a2ui-result")).toHaveAttribute("aria-live", "polite");
});
