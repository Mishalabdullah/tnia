import { expect, test } from "@playwright/test";

test("first run keeps drafts available and provider setup fits the minimum window", async ({ page }) => {
  await page.setViewportSize({ width: 720, height: 520 });
  await page.addInitScript(() => {
    let connections = 0;
    Object.assign(globalThis, {
      isTauri: true,
      __TAURI_INTERNALS__: {
        async invoke(command: string, args: { revision: number; provider: string; executable: string }) {
          if (command === "load_workspace") return null;
          if (command === "save_workspace") return args.revision + 1;
          if (command === "connect_provider" && args.provider === "codex") {
            if (args.executable !== "/fixture/codex") throw new Error("Codex executable not found.");
            return ++connections === 1 ? [{ id: "initial", name: "Initial model" }] : [{ id: "refreshed", name: "Refreshed model" }];
          }
          throw new Error(`Unexpected desktop command: ${command}`);
        },
      },
    });
  });
  await page.goto("/");

  const editor = page.getByRole("textbox", { name: "Message" });
  const setup = page.getByRole("button", { name: "Connect a provider" });
  await expect(setup).toBeInViewport();
  await expect(editor).not.toBeFocused();
  await editor.fill("Keep this draft while connecting.");
  await expect(page.getByRole("button", { name: "Send message" })).toBeDisabled();
  await setup.click();

  const settings = page.getByRole("dialog", { name: "Provider settings" });
  for (const provider of ["Codex", "Claude Code", "Antigravity", "OpenCode"]) {
    await expect(settings.getByRole("button", { name: `Connect ${provider}`, exact: true })).toBeInViewport({ ratio: 1 });
  }
  const codex = settings.getByRole("region", { name: "Codex" });
  const connect = codex.getByRole("button", { name: "Connect Codex" });
  const path = codex.getByRole("textbox", { name: "Executable path (optional)" });
  await expect(path).toBeHidden();
  await connect.click();
  await expect(codex.getByRole("alert")).toHaveText(/executable not found/);
  await codex.getByRole("button", { name: "Details for Codex" }).click();
  await path.fill("/fixture/codex");
  await expect(codex.getByRole("alert")).toBeHidden();
  await connect.click();
  const refresh = codex.getByRole("button", { name: "Refresh Codex models" });
  await expect(refresh).toBeEnabled();
  await expect(codex.getByText("Connected", { exact: true })).toBeVisible();
  await refresh.click();
  await expect(refresh).toBeEnabled();
  await settings.getByRole("button", { name: "Done" }).click();
  await expect(editor).toBeFocused();
  await expect(editor).toHaveValue("Keep this draft while connecting.");
  await expect(page.getByRole("button", { name: "Send message" })).toBeEnabled();
  await page.getByRole("button", { name: "Chat model: CLI default" }).click();
  await expect(page.getByRole("button", { name: "Refreshed model refreshed" })).toBeVisible();
  for (const starter of ["Explain a topic", "Compare two charts", "Make a plan"]) {
    await expect(page.getByRole("button", { name: starter })).toBeInViewport({ ratio: 1 });
  }

  await expect(page.getByRole("button", { name: "Provider settings", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  await codex.getByRole("button", { name: "Disconnect Codex" }).click();
  await expect(connect).toBeFocused();
  await settings.getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("button", { name: "Send message" })).toBeDisabled();
  await expect(editor).toHaveValue("Keep this draft while connecting.");
});
