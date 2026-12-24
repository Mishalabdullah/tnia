# Tnia landing

Static Astro site for Tnia (`tnia.xyz`) and its first product, Wing: the homepage at `/` and the Wing product page at `/wing`.

Wing’s positioning is one chat interface for the AI tools you already sign in to through the CLIs installed on your Mac. It does not download or manage models. Keep copy grounded in `wing/README.md`; speculative future integrations are not part of this site.

## Develop

From `landing/`:

```sh
npm install
npm run astro -- dev --background
```

Manage the background dev server with `npm run astro -- dev status`, `npm run astro -- dev logs`, and `npm run astro -- dev stop` (see `AGENTS.md`). The server runs at `http://localhost:4321`.

## Build

```sh
npm run build
npm run preview
```

The static site is written to `dist/`.

## Design — short visual iteration

Both pages are now short, visual and product-led rather than long marketing pages.

- **Home** is a Swiss brand poster: the full-width pixel **tnia** wordmark, one sentence, and Wing as the only featured work. A cropped dark Wing app slice bleeds off the right edge of the page and contains a live hosting calculator; “Open Wing” is the single primary destination.
- **Wing** has a compact identity row, a compact four-provider row, one primary destination (“Set up Wing”), and the authentic interactive app preview starting near the top of the page. The app dominates the first screen: its sidebar switches four sample chats, one each for Codex (hosting calculator), Claude Code (project search), Google Antigravity (interactive chart), and OpenCode (markdown reply).
- **Disclosures** hold supported CLI details, privacy facts, and accurate source setup in three native `<details>` rows. Linking to `/wing#setup` or pressing “Set up Wing” opens the setup disclosure.
- **Navigation** is intentionally minimal: the pixel wordmark (home/top) and the System / Light / Dark switch. No duplicate page nav or footer link farm.
- **Palette and type**: white surfaces on `#f7f7f8` paper, `#111214` ink, readable secondary neutrals, soft hairlines, and restrained Klein blue (`#002fa7`, dark `#7c9cff`) for the primary action, active controls, focus rings, and pixel art. The dark Wing app preview stays dark in both themes using flat surfaces, no shadows or decorative gradients. Helvetica Neue carries the Swiss page typography; Roboto is kept for the native Wing app preview. Authentic Wing mark and Google Antigravity icon gradients are preserved.

### Measured result

Visible editorial words are counted in rendered `<main>` text excluding the interactive app/demo containers (`#wing-preview`, `.preview`, `[data-wing-moment]`, `[data-chart-demo]`, `[data-project-demo]`, `.reply`), theme controls, header, footer, and collapsed disclosure bodies.

| Metric | Before (`638ec89`) | After | Change |
| --- | ---: | ---: | ---: |
| Home editorial words | 453 | 29 | −93.6% |
| Home height, 1440px / 390px | 4570 / 5328px | 1043 / 936px | −77% / −82% |
| Wing editorial words outside demo | 702 | 29 | −95.9% |
| Wing height collapsed, 1440px / 390px | 5362 / 7272px | 1040 / 1039px | −81% / −86% |
| Wing app top, 1440px / 390px | 553 / 811px | 198 / 300px | starts in first viewport |

## Structure

- `src/pages/index.astro` — homepage (`/`): pixel poster, one sentence, featured Wing work, cropped live product moment
- `src/pages/wing.astro` — Wing product page (`/wing`): compact hero, provider row, interactive app, native Supported CLIs / Privacy / Setup disclosures, hash-to-open setup script
- `src/components/WingMoment.astro` — cropped dark Wing conversation slice with the working hosting calculator slider (same 30-day, `$0.45` per 1,000 math)
- `src/components/WingPreview.astro` — authentic interactive Wing app sample: working sidebar toggle, four provider-fixed sample chats, hosting calculator, embedded chart, embedded project search, markdown reply; no fake controls or composer
- `src/components/ChartDemo.astro` — compact dark chart reply embedded in the Traffic mix chat: APAC share slider (10–70%) reallocating 60/40 to US East/EU West, Bar/Pie toggle
- `src/components/ProjectDemo.astro` — compact dark project tree/search reply embedded in the Project search chat: five sample chats across projects and a Docs subproject, search filter (⌘K/Ctrl K when visible, Escape clears), collapsible projects, selected-thread detail
- `src/components/PixelWordmark.astro` — SVG pixel “tnia” lettering with blue near extrusion, blue hatch far extrusion, and drifting pixels
- `src/components/WingMark.astro` — authentic Wing mark gradients
- `src/components/ProviderIcon.astro` — Codex, Claude Code, Google Antigravity (authentic gradient), OpenCode icons
- `src/components/Icon.astro` — shared line icons for the app preview
- `src/components/SiteHeader.astro` — pixel wordmark + accessible System / Light / Dark radiogroup and persistence/pageshow script
- `src/components/SiteFooter.astro` — minimal wordmark + copyright
- `src/layouts/Layout.astro` — shared head, metadata, first-paint theme script and critical background
- `src/styles/global.css` — light/dark tokens, Roboto face, reset, shared button/code/focus styles
- `src/styles/wing-preview.css` — flat dark Wing window, sidebar, workspace, chat, calculator preview styles
- `public/fonts/roboto-var.woff2` — Roboto for Wing UI previews (OFL, copied from `wing/public/fonts`)

## Product facts kept

- Supported harnesses and notes: Codex (`codex`), Claude Code (`claude`), Google Antigravity (`agy`, requires `agy` 1.5.24 or later and loads the chat agent from its own working directory), OpenCode (`opencode`, separate configuration directory; personal plugins, MCP servers, and custom OpenCode-config models do not load).
- If Wing cannot find a CLI binary, enter its absolute executable path in Settings.
- Privacy: projects, transcripts, drafts, connections, and model choices live in `tnia.sqlite` in the desktop app data folder on the Mac. No Wing account or server; each CLI keeps its credentials/history and talks directly to its provider.
- Setup: Wing is in development with no public download. Running from source requires an existing copy of this repository, Node.js, and Tauri’s macOS build prerequisites; commands and the macOS desktop-session note live in the Setup disclosure.

## Themes

Both pages share light and dark themes and follow the device setting by default.

- **Default / System**: tokens use CSS `light-dark()` with `color-scheme: light dark`, so the device preference applies even without JavaScript. Light is `#f7f7f8` paper with white surfaces and `#111214` ink; dark is `#0f1012` paper with `#15161a` surfaces and `#f5f5f6` ink. Blue is `#002fa7` in light and `#7c9cff` in dark. A small inline script in `Layout.astro` reads the saved preference before first paint, sets `data-theme` and `data-theme-pref`, and updates `theme-color` (`#f7f7f8` / `#0f1012`); critical inline CSS paints the matching background immediately.
- **Header switch**: `SiteHeader.astro` renders an accessible `radiogroup` with **System**, **Light**, and **Dark** (native radios, arrow-key navigation, visible blue focus ring, blue active state). Choosing **System** returns to live device settings, including changes while the page is open.
- **Persistence and fallback**: stored in `localStorage` under `tnia-theme`, with a `tnia-theme` cookie fallback when storage is blocked or throws. Cross-tab `storage` events are applied when storage is available. On `pageshow` (including back-forward cache restores), the header script re-reads the stored preference and re-applies theme, `theme-color`, and the selected control.
- **Favicon**: `public/favicon.svg` is a Klein blue pixel tile in light mode and a brighter blue tile in dark mode, switching under `prefers-color-scheme: dark`.
