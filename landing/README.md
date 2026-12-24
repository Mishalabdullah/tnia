# Tnia landing

Static Astro site for Tnia (`tnia.xyz`) and its first product, Wing: the catalog homepage at `/` and the Wing product page at `/wing`.

## Develop

From `landing/`:

```sh
npm install
npm run astro -- dev --background
```

Manage the background server with `npm run astro -- dev status`, `npm run astro -- dev logs`, and `npm run astro -- dev stop` (see `AGENTS.md`). It runs at `http://localhost:4321`.

## Build

```sh
npm run build
npm run preview
```

The static site is written to `dist/`.

## Design — Quiet software catalog

A narrow Swiss catalog: a small text wordmark, one short introduction for developer-first tools, and a plain product list. No poster, illustration, marketing sections, external fonts, or network requests.

- **Home (`/`)**: `Tnia` wordmark and theme switch, a two-line introduction, and a single linked product row for Wing with the native app icon from `wing/src-tauri/icons/128x128@2x.png`, a concise macOS description, `macOS · In development`, and a subtle arrow affordance. The whole row is one link to `/wing`.
- **Wing (`/wing`)**: `← Tnia` back link, native icon and title, one-line macOS description, one real Wing screenshot, and three compact detail rows: CLIs, Availability, Privacy. No download button or placeholder link.
- **Theme**: compact System / Light / Dark segmented radio control in the header. System follows the device live; the choice is stored in `localStorage` under `tnia-theme` with a `tnia-theme` cookie fallback. A small inline script in `Layout.astro` applies the theme before first paint; `ThemeSwitch.astro` handles selection, cross-tab `storage` sync, live system changes, and `pageshow` re-sync. Tokens use CSS `light-dark()` so System works without JavaScript. Light paper is `#f5f4ef`; dark paper is `#141412`.
- **Typography**: system sans stack (SF Pro / Helvetica Neue / Arial) and system monospace for commands and counts. No bundled fonts.

## Structure

- `src/pages/index.astro` — catalog homepage
- `src/pages/wing.astro` — Wing product page
- `src/layouts/Layout.astro` — head, metadata, first-paint theme bootstrap
- `src/components/Header.astro` — small `Tnia` wordmark; `← Tnia` back link on `/wing`
- `src/components/ThemeSwitch.astro` — accessible System/Light/Dark switch and persistence
- `src/components/Footer.astro` — minimal copyright
- `src/styles/global.css` — light/dark tokens, reset, shared catalog styles
- `public/favicon.svg` — small `t` tile that swaps with `prefers-color-scheme`
- `public/wing-icon.png` — native Wing app icon copied unchanged from `wing/src-tauri/icons/128x128@2x.png`
- `public/wing-app.png` — real Wing UI screenshot (1600 × 1066)

## Product screenshot

`public/wing-app.png` is a screenshot of Wing's actual built UI (`wing/dist`), not a mock or CSS recreation. It was captured locally against only `127.0.0.1` with external requests blocked, using Playwright's Chromium launcher with the locally installed Brave executable (`/Applications/Brave Browser.app/Contents/MacOS/Brave Browser`) and a `window.__TAURI_INTERNALS__` workspace fixture in `page.addInitScript` — the same Tauri-mock approach as `wing/tests`. The fixture contains only benign sample content (projects Launch planning and Platform, chats “CI cache savings”, “Release checklist”, “Postgres index notes”, and “Traffic mix”, plus a CI-savings slider) and used a fresh non-persistent browser context. No installed Wing app, workspace database, or personal data was opened. The 2400 × 1600 capture was resized to 1600 × 1066; the page renders it inside a thin bordered frame.

## Product facts kept

Grounded in `wing/README.md` and the Wing source:

- Supported CLIs and existing sign-ins: Codex (`codex`), Claude Code (`claude`), Google Antigravity (`agy`, 1.5.24 or later), OpenCode (`opencode`). If Wing cannot find a binary, set its absolute executable path in Settings. OpenCode runs with a separate configuration directory, so personal plugins, MCP servers, and custom models do not load.
- Availability: in development, no public download. Running from source requires an existing copy of the repository, Node.js, and Tauri’s macOS build prerequisites. Commands are `cd wing`, `npm ci`, `npm run tauri dev`; on macOS run from Terminal.app or a plain Ghostty tab outside background multiplexers such as Herdr.
- Privacy: projects, chats, drafts, connections, and model choices stay in `tnia.sqlite` on the Mac. There is no Wing account or server; each CLI keeps its own credentials and session history and talks directly to its provider.
