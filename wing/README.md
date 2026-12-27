# Wing

Wing is a desktop chat app for Codex, Claude Code, Google Antigravity, and OpenCode. It launches the installed CLIs using their existing sign-ins.

## Run the desktop app

From `wing/`:

```sh
npm ci
npm run tauri dev
```

On macOS, run desktop development from Terminal.app or a plain Ghostty tab outside a background multiplexer such as Herdr. Wing stops before opening a window if it cannot verify that it is in the desktop session. You can also build a local app with `npm run tauri build -- --debug --bundles app` and open `src-tauri/target/debug/bundle/macos/Wing.app` in Finder.

1. Install and sign in to the CLIs you want to use in your terminal.
2. Open **Settings** in Wing and click **Connect** next to each harness you want to use. If Wing cannot find a CLI, enter its absolute executable path and try again. Antigravity requires `agy` version 1.5.24 or later.
3. Choose a connected harness and search its models in the top bar. Select **CLI default** to let the CLI choose a model. Reopen a chat from the sidebar to continue its CLI session.

## Color schemes

Open **Settings → Appearance** to choose from 24 [Omarchy color schemes](https://github.com/omacom/omarchy/tree/e39bb09e73a1b7a2eb7e9a7bcd5bd59112f3c10e/themes). New workspaces start with Tokyo Night. Filter by Dark or Light, then select a scheme to apply its colors.

The bundled palettes come from the `quattro` branch’s `colors.toml` files and work offline. See the [Omarchy license](public/omarchy-LICENSE.txt).

## Desktop releases

Every push to `main`, including a merged pull request, runs [Release Wing](../.github/workflows/release.yml). GitHub Actions builds these installers in parallel:

- macOS: one universal DMG for Apple Silicon and Intel
- Windows x64: NSIS EXE and MSI
- Linux x64: AppImage, DEB, and RPM

The workflow publishes a GitHub Release with all six installers and `SHA256SUMS.txt` only after every build succeeds. The tag points at the triggering commit. The major and minor version come from `src-tauri/tauri.conf.json`; the patch number is the workflow run number. For example, run 1 with base version `0.1.0` publishes `v0.1.1`. Rerunning a failed workflow keeps its version.

GitHub Actions must be enabled and the publish job needs `contents: write`. The workflow does not use developer signing certificates or Apple notarization, so macOS and Windows may show security warnings.

## Chat with interactive previews

Ask to see a pie chart, bar graph, or slider to get an [A2UI](https://a2ui.org/quickstart/) preview in the reply. Slider changes stay in the preview and do not send another message.

Assistant replies render Markdown. Calculator previews update their results as you move a slider. Previews saved before live calculations were added still display their original static results.

All four CLIs receive the shared [system prompt](system-prompt.md) and [A2UI catalog instructions](src-tauri/a2ui-prompt.md). Wing starts each CLI with chat-only restrictions, so an assistant can discuss a plan without editing project files. Antigravity uses Wing's own working directory to load the chat agent. OpenCode uses its existing sign-in with a separate configuration directory, so user plugins and MCP servers do not load through Wing.

When you continue a chat from before this update, Wing starts a new CLI session with recent messages as context. The full transcript stays in Wing.

## Organize chats

- Click **New project** beside **Projects** to create a project. Use a project’s **Edit project** button to rename it, choose an icon, or create a subproject.
- In **Edit project**, click **Delete project** and confirm. Chats and subprojects move up one level.
- Drag a chat onto a project to move it. Drag it onto **Chats** to move it out of a project. You can also use the chat’s **Move chat** button.
- Click the plus beside a project to start a chat in it. The main **New chat** button also uses the project you’re in. Use the plus beside **Chats** to start outside any project.
- Click a project’s chevron to expand or collapse its contents.

## Personalize and use the keyboard

Open **Settings** to connect providers, pick an accent color, or switch between the system, light, and dark themes. Open **Shortcut guide** in the sidebar, or press `?` outside a text box, to see every keyboard shortcut. Press `⌘K` on a Mac (`Ctrl+K` on other systems) to search chats.

Projects organize chats in Wing. Moving a chat leaves its CLI session and working directory unchanged.

Wing saves projects, transcripts, drafts, connections, and model choices in `tnia.sqlite` in the desktop app’s data folder. The database stays on your device. Each CLI continues to manage its own credentials and session history.

## Test the chat transcript

From `app/`, run `npx playwright install chromium webkit` once, then run `npm test`. The browser tests cover saved and streaming Markdown, live calculator results, and invalid previews without a provider login.
