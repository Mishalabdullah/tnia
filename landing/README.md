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

A narrow Swiss catalog: a small text wordmark, one short personal introduction, and a plain tool list. No poster, illustration, marketing sections, studio or first-person plural voice, external fonts, or network requests. Page titles and descriptions carry the same personal copy and Mishal byline.

- **Home (`/`)**: `Tnia` wordmark and theme switch; the headline `I build tools for myself.` (the page `h1`), intro `Use them if you want. Think you can do better? Fork them and prove it.`, compact byline `Built by Mishal` with `Mishal` linked to `https://mishalabdullah.com`, and the goal line `My goal: free and open source software for macOS, Windows, and Linux.` Then a `Tools` list with a single linked row for Wing using the native app icon from `wing/src-tauri/icons/128x128@2x.png`, the description `A local desktop chat app for the AI CLIs you already sign in to.`, `In development`, and a subtle arrow affordance. The whole row is one link to `/wing`. There is no license file in the repository, so free and open source is framed as a goal (`My goal: …`) rather than a current license claim. The page description metadata repeats the same headline, intro, and goal copy.
- **Wing (`/wing`)**: `← Tnia` back link, native icon and title, one-line description (`A local desktop chat app for the AI CLIs you already sign in to. On macOS, it waits at the screen edge as a floating panel.`), an inline `Try the macOS pop-up` button beside the description with a sample-only note, the interactive floating panel demo below, one real Wing screenshot that opens full size in a new tab, four concise fact rows (CLIs, Platforms, Availability, Privacy), and one collapsed native `<details>` disclosure labeled `Build from source (macOS)` holding prerequisites, commands, and the macOS desktop-session note. No download button or placeholder link. Its metadata title is `Wing — A local desktop chat app for my AI CLIs · Tnia`.
- **Byline and footer**: `Footer.astro` renders `Built by Mishal` beside the copyright, with `Mishal` linking to `https://mishalabdullah.com` (`target="_blank"`, `rel="noopener noreferrer"`). The homepage shows the same compact byline in its intro stack and passes `showByline={false}` to the footer, so the byline is visible once on both `/` and `/wing` without duplicate links. On the homepage the wordmark is a plain `span` so the intro headline is the single `h1`; on `/wing` the wordmark is the back link and the product title is the `h1`.
- **Theme**: compact System / Light / Dark segmented radio control in the header. System follows the device live; the choice is stored in `localStorage` under `tnia-theme` with a `tnia-theme` cookie fallback. A small inline script in `Layout.astro` applies the theme before first paint; `ThemeSwitch.astro` handles selection, cross-tab `storage` sync, live system changes, and `pageshow` re-sync. Tokens use CSS `light-dark()` so System works without JavaScript. Light paper is `#f5f4ef`; dark paper is `#141412`. The floating panel demo keeps its own dark macOS chrome in both page themes.
- **Typography**: system sans stack (SF Pro / Helvetica Neue / Arial) and system monospace for commands and code. No bundled fonts.

## Wing floating panel demo

`WingPanelDemo.astro` is a self-contained, sample-only recreation of Wing’s macOS edge chat. All of its behaviour is client-side and it makes no network requests, loads no external fonts or images beyond the local Wing icon, and contains no inert controls.

- **Placement and open controls**: a small Wing logo tab sits fixed at the right viewport edge, vertically centered. The inline `Try the macOS pop-up` button beside the Wing description and the edge tab both toggle the panel.
- **Panel chrome**: on desktop, the panel is a fixed dark (`#121212`) rounded `420 × 620` panel inset `38px` from the right edge (clearing the edge tab) and vertically centered. On narrow or short viewports it shrinks to fit: `calc(100vw - 16px)` wide on phones, capped in height to the dynamic viewport, with internal transcript scrolling and no page-level horizontal overflow. Even at `320px` wide, header controls, follow-up chips, and code blocks stay inside the panel.
- **Header**: Wing app icon, chat title, provider line with status dot, `Chats` switcher button, pin toggle, and close button. Each updates its ARIA state (`aria-expanded`, `aria-pressed`, labels) when used.
- **Chats switcher**: replacing the chat view with a searchable list of three sample chats: `VPS disk space` (OpenCode), `CI cache savings` (Codex), and `Release checklist` (Claude Code). Search filters by title or provider and shows an empty state; selecting a chat updates the header and transcript and returns focus to `Chats`.
- **VPS disk space**: a sample user bubble asking how much free space is left on the VPS, followed by an OpenCode reply containing `df -h` output with an `Avail` column, a `df -h /` check, and a short conclusion. Three suggested follow-ups (`What’s using /?`, `Clean up Docker`, `Check inodes`) append the corresponding user message and a realistic canned reply with sample command output.
- **CI cache savings**: a Codex answer with a working `CI runs per day` range slider (`10–120`, step `5`, default `40`). Moving it by pointer or keyboard updates the value badge, `Hours saved per month`, `Minutes saved per month`, the fill track, and `aria-valuetext` in place (runs × 6 minutes × 30 days). Follow-ups answer 20 runs/day, workday conversion, and a 22-workday month.
- **Release checklist**: a Claude Code answer with a short checklist and three follow-ups (rollback steps, smoke tests, shortened version).
- **Sample state**: used follow-ups are removed, and after the last one the footer offers `Restart sample chat`, which restores that chat’s initial messages and slider value. Switching chats preserves each sample chat’s state until reload.
- **Accessibility and dismissal**: the panel is a labelled `role="dialog"` with a visually hidden `aria-describedby` sample-only note and visible `Sample only` footer notes. Opening moves focus into the panel; Tab and Shift+Tab stay trapped within it; close, Escape, and trigger toggles restore focus to the opener. Escape closes the switcher first when it is open, otherwise closes the panel. Unpinned panels close on outside pointer presses; pinning (`aria-pressed="true"`) keeps the panel open across outside clicks, while Escape and the close button still dismiss it. `⌘K` / `Ctrl+K` toggles the switcher while the panel is open. Focus-visible outlines are high contrast on the dark chrome, and motion respects `prefers-reduced-motion`.
- **Sample-only framing**: the inline note beside `Try the macOS pop-up`, the footer note, the switcher note, and the dialog description all say the demo is a sample with canned replies. Data lives in `src/data/wing-demo.ts` and is not loaded from Wing, a workspace database, or any CLI.

## Structure

- `src/pages/index.astro` — catalog homepage
- `src/pages/wing.astro` — Wing product page
- `src/layouts/Layout.astro` — head, metadata, first-paint theme bootstrap
- `src/components/Header.astro` — small `Tnia` wordmark (`span` on home, `← Tnia` back link on `/wing`)
- `src/components/ThemeSwitch.astro` — accessible System/Light/Dark switch and persistence
- `src/components/Footer.astro` — minimal copyright and `Built by Mishal` external link (shown in footer on `/wing`; home keeps the byline in its intro stack)
- `src/components/WingPanelDemo.astro` — edge tab, floating panel markup, dark macOS styles, and interaction script
- `src/components/ProviderIcon.astro` — small inline SVG marks for Codex, Claude Code, and OpenCode in the sample chat switcher
- `src/data/wing-demo.ts` — typed sample chats, replies, follow-ups, and slider settings for the panel demo
- `src/styles/global.css` — light/dark tokens, reset, shared catalog styles
- `public/favicon.svg` — small `t` tile that swaps with `prefers-color-scheme`
- `public/wing-icon.png` — native Wing app icon copied unchanged from `wing/src-tauri/icons/128x128@2x.png`
- `public/wing-app.png` — real Wing UI screenshot (1600 × 1066)

## Product screenshot

`public/wing-app.png` is a screenshot of Wing's actual built UI (`wing/dist`), not a mock or CSS recreation. It was captured locally against only `127.0.0.1` with external requests blocked, using Playwright's Chromium launcher with the locally installed Brave executable (`/Applications/Brave Browser.app/Contents/MacOS/Brave Browser`) and a `window.__TAURI_INTERNALS__` workspace fixture in `page.addInitScript` — the same Tauri-mock approach as `wing/tests`. The fixture contains only benign sample content (projects Launch planning and Platform, chats “CI cache savings”, “Release checklist”, “Postgres index notes”, and “Traffic mix”, plus a CI-savings slider) and used a fresh non-persistent browser context. No installed Wing app, workspace database, or personal data was opened. The 2400 × 1600 capture was resized to 1600 × 1066; the page renders it inside a thin bordered frame and links it to the full-size image in a new tab.

## Product facts kept

Grounded in `wing/README.md` and the Wing source:

- **Goal framing**: there is no license file, so the site says `My goal: free and open source software for macOS, Windows, and Linux.` rather than claiming a released license. The headline, intro (`Use them if you want. Think you can do better? Fork them and prove it.`), byline, goal, and metadata are first-person singular and direct; the demo sample chat messages also avoid first-person plural phrasing.
- **App type and platform**: Wing is a local desktop chat app built with Tauri. Tauri targets macOS, Windows, and Linux, but Wing is developed and tested on macOS only today; Windows and Linux builds are explicitly marked as not validated yet. No download button or public availability is claimed.
- **Supported CLIs and existing sign-ins**: Codex, Claude Code, Google Antigravity, and OpenCode. Technical setup details (repository copy, Node.js, Tauri’s macOS build prerequisites, `cd wing`, `npm ci`, `npm run tauri dev`, and running from Terminal.app or a plain Ghostty tab outside background multiplexers such as Herdr) sit under `Build from source (macOS)`.
- **Availability**: in development, no public download; running Wing requires source access.
- **Privacy**: projects, chats, and history stay on your device; each CLI keeps its own credentials and talks directly to its provider.
- **Demo content**: the floating panel’s VPS, CI cache, and release checklist replies (including `df -h` output and savings numbers) are canned sample content for the landing page demo, not Wing features or live data.
