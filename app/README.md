# TNIA

TNIA is a desktop app for Codex, Claude Code, Google Antigravity, and OpenCode. It launches the installed CLIs and uses their existing accounts and settings.

## Run the desktop app

From `app/`:

```sh
npm ci
npm run tauri dev
```

On macOS, run desktop development from Terminal.app or a plain Ghostty tab outside a background multiplexer such as Herdr. TNIA stops before opening a window if it cannot verify that it is in the desktop session. You can also build a local app with `npm run tauri build -- --debug --bundles app` and open `src-tauri/target/debug/bundle/macos/TNIA.app` in Finder.

1. Install and sign in to the CLIs you want to use in your terminal.
2. Open **Settings** in TNIA and click **Connect** next to each harness you want to use. If TNIA cannot find a CLI, enter its absolute executable path and try again. Antigravity requires `agy` version 1.5.24 or later.
3. Choose a connected harness and search its models in the top bar. Select **CLI default** to use the harness’s configured model. Reopen a chat from the sidebar to continue the same CLI session.

## Organize chats

- Click **New folder** beside **Folders** to create a folder. Use a folder’s **Edit folder** button to rename it, choose an icon, or create a subfolder.
- In **Edit folder**, click **Delete folder** and confirm. Chats and subfolders move up one level.
- Drag a chat onto a folder to move it. Drag it onto **Unfiled chats** to move it out of a folder. You can also use the chat’s **Move chat** button.
- Click the plus beside a folder to start a chat in it. The main **New chat** button also uses the folder you’re in. Use the plus beside **Unfiled chats** to start outside any folder.
- Click a folder’s chevron to expand or collapse its contents.

Folders organize chats in TNIA. Moving a chat leaves its CLI session and working directory unchanged.

TNIA saves folders, transcripts, drafts, connections, and model choices in `tnia.sqlite` in the desktop app’s data folder. The database stays on your device. Each CLI continues to manage its own credentials and session history.

The app uses headless CLI mode. For tool actions that require interactive approval, use the provider’s terminal interface or configure its permissions there.
