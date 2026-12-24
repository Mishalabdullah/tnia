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

## Design — short visual iteration 2

Both pages remain short, visual and product-led. Iteration 2 refines composition, interaction and mobile controls without adding sections.

- **Home** is a Swiss brand poster with no mini logo in the header: the full-width pixel **tnia** wordmark leads directly into the oversized line “Independent software for developers.” Wing is the only featured work, with its title as the single editorial link and a real inline SVG directional arrow. A cropped dark Wing app slice contains the interactive traffic chart (Bar/Pie and APAC share slider), bleeds off the right edge on desktop, and keeps equal 20px gutters with all corners rounded on phones.
- **Wing** gives the identity row more breathing room: Wing mark and title, tagline, status, and the one primary action “Build from source” (opens Setup, also via `/wing#setup`). Below is the compact four-provider row and the app preview with no outer double frame. The default Codex chat opens with a developer-specific CI cache calculator: 40 runs/day × 6 min saved × 30 days = 7,200 min → 120 h/month, recalculated live from 10–120 runs/day. Other samples remain Project search (Claude Code), Traffic mix chart (Google Antigravity), and Postgres notes (OpenCode).
- **Mobile Wing** shows a visible labeled “Sample chats” switcher in the app header; it opens the sidebar overlay, closes on chat selection, scrim click, or Escape, and makes the workspace inert while open.
- **Disclosures** are three native `<details>` rows: Connection requirements, Privacy, and Setup. “Build from source” and `/wing#setup` open Setup.
- **Theme switch**: compact accessible SVG icon choices (System monitor, Light sun, Dark moon) with human labels shown on hover/focus, screen-reader labels, and a subtle neutral active state rather than a bright blue pill. Persistence, cookie fallback, System live-follow, storage sync, and `pageshow` re-sync remain.
- **Palette and type**: white surfaces on `#f7f7f8` paper, `#111214` ink, readable secondary neutrals, soft hairlines, and restrained Klein blue (`#002fa7`, dark `#7c9cff`) for the primary action, focus rings, arrow, and pixel art. The dark Wing app preview stays dark in both themes using flat surfaces, no shadows or decorative gradients. Helvetica Neue carries the Swiss page typography; Roboto is kept for the Wing app UI. Authentic Wing mark and Google Antigravity icon gradients are preserved.

### Measured result

Visible editorial words are counted in rendered `<main>` text excluding the interactive app/demo containers (`#wing-preview`, `[data-wing-moment]`, `[data-chart-demo]`, `[data-project-demo]`), theme controls, header, footer, and collapsed disclosure bodies.

| Metric | Before (`638ec89`) | Iteration 1 (`052b89b`) | Iteration 2 | Change vs. before |
| --- | ---: | ---: | ---: | ---: |
| Home editorial words | 453 | 29 | 19 | −95.8% |
| Home height, 1440px / 390px | 4570 / 5328px | 1043 / 936px | 1105 / 952px | −76% / −82% |
| Wing editorial words outside demo | 702 | 29 | 29 | −95.9% |
| Wing height collapsed, 1440px / 390px | 5362 / 7272px | 1040 / 1039px | 1049 / 1020px | −80% / −86% |
| Wing app top, 1440px / 390px | 553 / 811px | 198 / 300px | 229 / 321px | starts in first viewport |
| Theme selector | text segmented | text segmented | icon switch + hover/focus labels | no bright blue chip |

## Structure

- `src/pages/index.astro` — homepage (`/`): logo-less header poster, oversized pixel wordmark + integrated sentence, single linked Wing title with SVG arrow, cropped live traffic-chart moment
- `src/pages/wing.astro` — Wing product page (`/wing`): breathing-room hero, “Build from source”, provider row, single-frame interactive app, native Connection requirements / Privacy / Setup disclosures, hash-to-open setup script
- `src/components/WingMoment.astro` — cropped dark Wing conversation slice embedding the live `ChartDemo` traffic chart with Google Antigravity provider pill; desktop right bleed, phone equal gutters
- `src/components/WingPreview.astro` — authentic interactive Wing app sample: working sidebar toggle and mobile “Sample chats” switcher, CI cache calculator by default, four provider-fixed sample chats, embedded chart, embedded project search, markdown reply; no fake controls or composer
- `src/components/ChartDemo.astro` — compact dark chart reply embedded in the home crop and Wing Traffic mix chat: APAC share slider (10–70%) reallocating 60/40 to US East/EU West, Bar/Pie toggle
- `src/components/ProjectDemo.astro` — compact dark project tree/search reply embedded in the Project search chat: five sample chats (CI cache savings default) across projects and a Docs subproject, search filter (⌘K/Ctrl K when visible, Escape clears), collapsible projects, selected-thread detail
- `src/components/PixelWordmark.astro` — SVG pixel “tnia” lettering with blue near extrusion, blue hatch far extrusion, and drifting pixels
- `src/components/WingMark.astro` — authentic Wing mark gradients
- `src/components/ProviderIcon.astro` — Codex, Claude Code, Google Antigravity (authentic gradient), OpenCode icons
- `src/components/Icon.astro` — shared line icons for the app preview and theme switch
- `src/components/SiteHeader.astro` — Wing-only home wordmark + compact SVG theme icon radiogroup with hover/focus labels and persistence/pageshow script
- `src/components/SiteFooter.astro` — minimal wordmark + copyright
- `src/layouts/Layout.astro` — shared head, metadata, first-paint theme script and critical background
- `src/styles/global.css` — light/dark tokens, Roboto face, reset, shared button/code/focus styles
- `src/styles/wing-preview.css` — flat dark single-frame Wing window, sidebar, mobile switcher, workspace, chat, calculator and responsive styles
- `public/fonts/roboto-var.woff2` — Roboto for Wing UI previews (OFL, copied from `wing/public/fonts`)

## Product facts kept

- Supported harnesses and notes: Codex (`codex`), Claude Code (`claude`), Google Antigravity (`agy`, requires `agy` 1.5.24 or later and loads the chat agent from its own working directory), OpenCode (`opencode`, separate configuration directory; personal plugins, MCP servers, and custom OpenCode-config models do not load).
- If Wing cannot find a CLI binary, enter its absolute executable path in Settings.
- Privacy: projects, transcripts, drafts, connections, and model choices live in `tnia.sqlite` in the desktop app data folder on the Mac. No Wing account or server; each CLI keeps its credentials/history and talks directly to its provider.
- Setup: Wing is in development with no public download. Running from source requires an existing copy of this repository, Node.js, and Tauri’s macOS build prerequisites; commands and the macOS desktop-session note live in the Setup disclosure.

## Themes

Both pages share light and dark themes and follow the device setting by default.

- **Default / System**: tokens use CSS `light-dark()` with `color-scheme: light dark`, so the device preference applies even without JavaScript. Light is `#f7f7f8` paper with white surfaces and `#111214` ink; dark is `#0f1012` paper with `#15161a` surfaces and `#f5f5f6` ink. Blue is `#002fa7` in light and `#7c9cff` in dark. A small inline script in `Layout.astro` reads the saved preference before first paint, sets `data-theme` and `data-theme-pref`, and updates `theme-color` (`#f7f7f8` / `#0f1012`); critical inline CSS paints the matching background immediately.
- **Header switch**: `SiteHeader.astro` renders an accessible `radiogroup` with compact SVG icons (monitor, sun, moon) for **System**, **Light**, and **Dark**. Each radio has a human accessible label; tooltips appear on hover and keyboard focus. Active state is a subtle neutral chip with a blue focus ring, not a bright blue fill. Choosing **System** returns to live device settings, including changes while the page is open.
- **Persistence and fallback**: stored in `localStorage` under `tnia-theme`, with a `tnia-theme` cookie fallback when storage is blocked or throws. Cross-tab `storage` events are applied when storage is available. On `pageshow` (including back-forward cache restores), the header script re-reads the stored preference and re-applies theme, `theme-color`, and the selected control.
- **Favicon**: `public/favicon.svg` is a Klein blue pixel tile in light mode and a brighter blue tile in dark mode, switching under `prefers-color-scheme: dark`.
