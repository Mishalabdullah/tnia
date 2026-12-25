# Tnia landing

Static Astro site for Tnia (`tnia.xyz`) and its first product, Wing: the catalog homepage at `/` and the Wing product page at `/wing`.

## Develop

Wing's dependencies must be installed so the landing build can compile the real Wing frontend into the sample:

```sh
cd ../wing && npm ci && cd ../landing
npm install
npm run astro -- dev --background
```

Manage the background server with `npm run astro -- dev status`, `npm run astro -- dev logs`, and `npm run astro -- dev stop` (see `AGENTS.md`). It runs at `http://localhost:4321`.

## Build

```sh
# once, if ../wing/node_modules is not present
(cd ../wing && npm ci)
cd landing
npm run build
npm run preview
```

The static site is written to `dist/`. An Astro integration runs `scripts/build-wing-demo.mjs` during config setup for both dev and build, so every landing build regenerates `public/wing-demo/` (gitignored) from `../wing/src` and copies it into `dist/wing-demo/`. The script imports Vite and `vite-plugin-solid` from `../wing/node_modules`, writes only to `landing/public/wing-demo/`, and never reads, edits, or rebuilds `../wing/dist`. It also skips Wing's `prebuild` scripts (`pdf-resources`, `panel`) so nothing in `../wing` is modified. If Wing's dependencies are missing, the build stops with a message to run `npm ci` in `../wing`.

## Design — Quiet software catalog

A narrow Swiss catalog for the intro and facts: a small text wordmark, one short personal introduction, and a plain tool list. No poster, illustration, marketing sections, studio or first-person plural voice, external fonts, or network requests. Page titles and descriptions carry the same personal copy and Mishal byline.

- **Home (`/`)**: `Tnia` wordmark and theme switch; the headline `I build tools for myself.` (the page `h1`), intro `Use them if you want. Think you can do better? Fork them and prove it.`, compact byline `Built by Mishal` with `Mishal` linked to `https://mishalabdullah.com`, and the goal line `My goal: free and open source software for macOS, Windows, and Linux.` Then a `Tools` list with a single linked row for Wing using the native app icon from `wing/src-tauri/icons/128x128@2x.png`, the description `A local desktop chat app for the AI CLIs you already sign in to.`, `In development`, and a subtle arrow affordance. The whole row is one link to `/wing`. There is no license file in the repository, so free and open source is framed as a goal (`My goal: …`) rather than a current license claim. The page description metadata repeats the same headline, intro, and goal copy.
- **Wing (`/wing`)**: `← Tnia` back link, native icon and title, one-line description (`A local desktop chat app for the AI CLIs you already sign in to. On macOS, it waits at the screen edge as a floating panel.`), the embedded real Wing app sample, four concise fact rows (CLIs, Platforms, Availability, Privacy), and one collapsed native `<details>` disclosure labeled `Build from source (macOS)` holding prerequisites, commands, and the macOS desktop-session note. The intro and facts stay in the 680px catalog column; the interactive sample and its `Interactive sample` toolbar expand to a centered 1200px maximum with responsive gutters, and `Enlarge` opens the same iframe in a full-viewport enlarged view. No download button or placeholder link. Its metadata title is `Wing — A local desktop chat app for my AI CLIs · Tnia`.
- **Byline and footer**: `Footer.astro` renders `Built by Mishal` beside the copyright, with `Mishal` linking to `https://mishalabdullah.com` (`target="_blank"`, `rel="noopener noreferrer"`). The homepage shows the same compact byline in its intro stack and passes `showByline={false}` to the footer, so the byline is visible once on both `/` and `/wing` without duplicate links. On the homepage the wordmark is a plain `span` so the intro headline is the single `h1`; on `/wing` the wordmark is the back link and the product title is the `h1`.
- **Theme**: compact System / Light / Dark segmented radio control in the header. System follows the device live; the choice is stored in `localStorage` under `tnia-theme` with a `tnia-theme` cookie fallback. A small inline script in `Layout.astro` applies the theme before first paint; `ThemeSwitch.astro` handles selection, cross-tab `storage` sync, live system changes, and `pageshow` re-sync. Tokens use CSS `light-dark()` so System works without JavaScript. Light paper is `#f5f4ef`; dark paper is `#141412`. The Wing sample seeds its initial Wing theme from the page's resolved theme on load/reset, then keeps Wing's own System/Light/Dark and accent controls inside the frame.
- **Typography**: system sans stack (SF Pro / Helvetica Neue / Arial) and system monospace for commands and code. No bundled fonts for the landing page; the embedded Wing sample serves its own local Wing/Roboto and KaTeX font files from `/wing-demo/`.

## Wing app sample

`WingAppDemo.astro` embeds the real Wing frontend from `wing/src` in a sandboxed iframe (`/wing-demo/index.html`). The default frame is a centered 1200px canvas (`1198px` content width inside 1px borders) at desktop widths, narrows with the page gutters, and fits a phone at 348–350px without page overflow. The intro, docs caption, and facts remain in the 680px column. `Enlarge` changes the same stage to a full-viewport dialog (with a toolbar at the top, body scroll lock, `inert` background, Escape/Close, and focus restoration) without reloading the iframe, so chat and settings state survive. On mobile the enlarged view fills the viewport.

- **Build**: `scripts/build-wing-demo.mjs` compiles `wing/index.html` + `wing/src` with Wing's own Vite/Solid setup into a separate output (`landing/public/wing-demo/`, never `wing/dist`), using `base: "/wing-demo/"`. It copies only the local Wing public assets the frontend needs (`wing.svg`, `caret*.svg`, `fonts/roboto-var.woff2`, `OFL.txt`), not `pdf-resources` or docs, then injects the two mock-bridge scripts before the module bundle and relocates Wing's root-absolute asset URLs under `/wing-demo/`.
- **Isolated mock Tauri bridge**: `src/demo/mock-tauri.js` runs before Wing and installs `window.isTauri = true` plus `window.__TAURI_INTERNALS__` (`invoke`, `transformCallback`, `unregisterCallback`, event stubs). It answers every command in memory: `load_workspace`/`save_workspace`, `connect_provider`, `run_turn`/`stop_turn` (streaming text over Wing's `Channel`), `desktop_snapshot`, `plugin:event|listen`, `list_memories`/`add_memory`/`update_memory`/`delete_memory`, and local `store_attachment`/`read_image_attachment`. It never launches a CLI, reads credentials, opens a database, or calls a provider or any network API. An in-memory `localStorage`/`sessionStorage` shim keeps Wing's preference writes out of the landing site's storage. Unsupported desktop commands (document editing, HTML previews, Word/PDF export, memory export, etc.) return a clear sample-only error.
- **Seeded sample workspace**: `src/demo/sample-workspace.js` defines fictional sample content: projects `Launch planning` (spark) and `Platform` (code), four chats across all four providers — `CI cache savings` (Codex, `gpt-5-codex`), `Release checklist` (Claude Code, `claude-sonnet-4-5`), `Postgres index notes` (OpenCode, `qwen3-coder`), and `Traffic mix` (Antigravity, `gemini-3-pro`) — local sample model lists, and three sample memories. No real credentials, personal data, or workspace database is included.
- **Interactive sample**: the initial `CI cache savings` chat contains a real Wing A2UI surface with a `CI runs per day` slider (`10–120`, step `5`, default `40`) that updates `Minutes saved per month` and `Hours saved per month` in place by keyboard or pointer (runs × 6 minutes × 30 days; 7,200 minutes / 120 hours at 40). `Traffic mix` uses Wing's A2UI pie chart. The rest of the real Wing UI works locally: new chat, project and chat switching, sidebar toggle, search (`⌘K`/`Ctrl+K`), composer, model search/switching, settings tabs (providers connect/disconnect, appearance accent/theme, response style, desktop toggles, memory add/delete), shortcuts, and stop response.
- **Local sample replies**: `run_turn` streams canned local responses (`replyFor`) for CI/cache prompts (rebuilding the slider from a mentioned run count), Postgres/index notes, release/rollback/smoke checklists, traffic mix chart, greetings, and a generic fallback that states clearly it is a local sample reply. No model or CLI is called.
- **Mobile behavior**: when the iframe is narrower than 620px, the mock bridge seeds Wing's sidebar hidden so the workspace, slider, composer, and settings fit a phone; the real `Show sidebar` control still opens projects and chats. The `Enlarge` view stays fullscreen responsive on phones.
- **Fallback and accessibility**: the iframe has a descriptive `title` and `sandbox="allow-scripts allow-same-origin allow-forms allow-popups"`; the page always shows an `Open full-size Wing screenshot (opens in a new tab)` link to `/wing-app.png`, and `<noscript>` repeats that fallback link. The landing page loads no external fonts, images, or scripts; verified requests stay on the local origin.
- **Sample-only framing**: the visible page note says the app is bundled sample content with local canned replies, no CLI, account, or network; the sample transcripts label their content as sample data.

### Tests run on the built `dist/` (Brave)

Using Playwright's Chromium launcher with the local Brave executable against `astro preview` of `dist/` (fresh non-persistent contexts; no external requests; no page/console errors beyond the expected sandbox combination warning):

- Desktop `1280×900`: frame measured `1198px` wide inside a `1200px` toolbar/canvas with intro and facts still ≤ `680px`; no horizontal overflow on the page or frame; CI slider keyboard (`ArrowRight`, `End`, `Home`, `ArrowLeft`) and pointer clicks update both monthly values; model search/switch (`GPT-5 mini`, `CLI default`); project/chat switches across Codex, Claude Code, OpenCode, and Antigravity; search empty state, filtering, `⌘K`, and focus restore; new chat, streaming local replies, follow-up slider at 25 runs/day, and stop response; settings provider disconnect/reconnect, Violet accent, Dark theme, memory add, Casual response style, Desktop tab, and Done, with no Wing appearance/desktop values written into the landing origin's `localStorage`; `Enlarge` measures over `1100×700`, preserves iframe state, sets `inert`, closes on Escape from the toolbar or from focus inside the iframe, and restores focus; `Reset` reloads the seeded workspace; landing Dark theme persists and seeds the demo iframe's theme. A separate desktop pass attached a local `notes.txt` and PNG icon, saw both chips render and preview, and sent a message with the attachments staged in memory.
- Desktop `1024×800`: frame narrows to `958px`, no overflow, enlarged view fills to `986px` wide.
- Mobile `390×844` (touch, DPR 2): frame `348px` wide, no page/iframe horizontal overflow, sidebar hidden by default with `Show sidebar` available, slider works, sidebar project/chat switching, model switch, mobile settings dialog fits and closes, new chat + composer pie-chart reply, enlarged view fills `390×844` and closes with focus restored.
- Small mobile `320×640` in dark system theme: landing and demo both resolve dark, no overflow, chat search opens from the keyboard with the sidebar hidden and switches to `Traffic mix`.

## Known limitations of the sample

- The mock workspace and settings live in memory; reloading the page, pressing `Reset`, or reloading the iframe restores the seeded state. There is no persistence to the landing origin's storage.
- Replies are local canned text and sample surfaces, not model output. Model names, providers, memories, and projects are fictional sample data; no CLI, credential, or provider is contacted and there is no native edge-chat, notch, chime, or desktop shell.
- Document/HTML preview editing, Word/PDF export, PDF attachment parsing, and memory export are not implemented in the bridge; those actions show a sample-only error or are unavailable. Plain text/Markdown/image attachment staging is local to the frame.
- The sample's initial Wing theme follows the landing theme on load/reset; changing the landing header theme afterward does not live-restyle the already-open iframe, and Wing's own Appearance settings inside the frame are independent of the landing theme.
- PDF resources are intentionally not copied into the demo bundle, keeping the landing build separate from Wing's generated Tauri assets.

## Structure

- `src/pages/index.astro` — catalog homepage
- `src/pages/wing.astro` — Wing product page
- `src/layouts/Layout.astro` — head, metadata, first-paint theme bootstrap
- `src/components/Header.astro` — small `Tnia` wordmark (`span` on home, `← Tnia` back link on `/wing`)
- `src/components/ThemeSwitch.astro` — accessible System/Light/Dark switch and persistence
- `src/components/Footer.astro` — minimal copyright and `Built by Mishal` external link (shown in footer on `/wing`; home keeps the byline in its intro stack)
- `src/components/WingAppDemo.astro` — wide responsive demo stage, Enlarge dialog, fallback screenshot link, and stage controls
- `src/demo/mock-tauri.js` — in-memory browser mock of Wing's Tauri bridge
- `src/demo/sample-workspace.js` — fictional sample workspace, models, memories, surfaces, and local replies
- `scripts/build-wing-demo.mjs` — builds real Wing from `../wing` into `public/wing-demo/` during Astro config setup
- `src/styles/global.css` — light/dark tokens, reset, shared catalog styles
- `public/favicon.svg` — small `t` tile that swaps with `prefers-color-scheme`
- `public/wing-icon.png` — native Wing app icon copied unchanged from `wing/src-tauri/icons/128x128@2x.png`
- `public/wing-app.png` — real Wing UI screenshot (1600 × 1066), linked as full-size fallback
- `public/wing-demo/` — generated demo output (gitignored; built on every dev/build)

## Product screenshot

`public/wing-app.png` is a screenshot of Wing's actual built UI (`wing/dist`), not a mock or CSS recreation. It was captured locally against only `127.0.0.1` with external requests blocked, using Playwright's Chromium launcher with the locally installed Brave executable (`/Applications/Brave Browser.app/Contents/MacOS/Brave Browser`) and a `window.__TAURI_INTERNALS__` workspace fixture in `page.addInitScript` — the same Tauri-mock approach as `wing/tests`. The fixture contains only benign sample content (projects Launch planning and Platform, chats “CI cache savings”, “Release checklist”, “Postgres index notes”, and “Traffic mix”, plus a CI-savings slider) and used a fresh non-persistent browser context. No installed Wing app, workspace database, or personal data was opened. The 2400 × 1600 capture was resized to 1600 × 1066; the page links it from the sample caption as the full-size fallback in a new tab.

## Product facts kept

Grounded in `wing/README.md` and the Wing source:

- **Goal framing**: there is no license file, so the site says `My goal: free and open source software for macOS, Windows, and Linux.` rather than claiming a released license. The headline, intro (`Use it if you want. Think you can do better? Fork them and prove it.`), byline, goal, and metadata are first-person singular and direct; the demo sample chat messages also avoid first-person plural phrasing.
- **App type and platform**: Wing is a local desktop chat app built with Tauri. Tauri targets macOS, Windows, and Linux, but Wing is developed and tested on macOS only today; Windows and Linux builds are explicitly marked as not validated yet. No download button or public availability is claimed.
- **Supported CLIs and existing sign-ins**: Codex, Claude Code, Google Antigravity, and OpenCode. Technical setup details (repository copy, Node.js, Tauri’s macOS build prerequisites, `cd wing`, `npm ci`, `npm run tauri dev`, and running from Terminal.app or a plain Ghostty tab outside background multiplexers such as Herdr) sit under `Build from source (macOS)`.
- **Availability**: in development, no public download; running Wing requires source access.
- **Privacy**: projects, chats, and history stay on your device; each CLI keeps its own credentials and talks directly to its provider.
- **Demo content**: the embedded sample's project names, chats, model lists, memories, CI savings numbers, SQL notes, release checklist, and traffic chart are fictional local sample content for the landing page demo, not Wing features or live data.
