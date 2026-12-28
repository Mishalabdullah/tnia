# Tnia landing

Static Astro site for Tnia (`tnia.xyz`) and its first product, Wing: the catalog homepage at `/` and the Wing product page at `/wing`.

## Develop

```sh
npm ci
npm run astro -- dev --background
```

Manage the background server with `npm run astro -- dev status`, `npm run astro -- dev logs`, and `npm run astro -- dev stop` (see `AGENTS.md`). It runs at `http://localhost:4321`.

## Build and check

```sh
npm run build
npm run preview
npm run check
npm test
```

The static site is written to `dist/`. `npm run check` runs dependency-free checks over `dist/` (metadata, linked JSON-LD, local references, crawl files, and visible content); `npm test` builds and then runs those checks.

## Design — Quiet software catalog

A narrow Swiss catalog for the intro and facts: a small text wordmark, one short personal introduction, and a plain tool list. No poster, illustration, marketing sections, studio or first-person plural voice, external fonts, or network requests. Page titles and descriptions carry the same personal copy and Mishal byline.

- **Home (`/`)**: `Tnia` wordmark and theme switch; the headline `I build tools for myself.` (the page `h1`), intro `Use them if you want. Think you can do better? Fork them and prove it.`, compact byline `Built by Mishal` with `Mishal` linked to `https://mishalabdullah.com`, and the goal line `My goal: free and open source software for macOS, Windows, and Linux.` Then a `Tools` list with a single linked row for Wing using the native app icon from `wing/src-tauri/icons/128x128@2x.png`, the description `A local desktop chat app for the AI CLIs you already sign in to.`, `macOS · Windows · Linux`, and a subtle arrow affordance. The whole row is one link to `/wing`. There is no license file in the repository, so free and open source is framed as a goal (`My goal: …`) rather than a current license claim. The page title is `Tnia — Developer tools by Mishal`; description metadata reads `I build tools for myself. Try Wing, a desktop chat app for Codex, Claude Code, Google Antigravity and OpenCode on macOS, Windows and Linux.`
- **Wing (`/wing`)**: hero definition, platform-aware downloads, short static product facts with linkable sections (`#what-is-wing`, `#supported-clis`, `#platforms`, `#local-history`, `#download`), and a GitHub repository link. The facts state the CLI tools and existing sign-ins, published installers for macOS/Windows/Linux with the macOS-only development and unvalidated Windows/Linux caveat, and the split between local projects/chat history and provider-side model inference.
- **Byline and footer**: `Footer.astro` renders `Built by Mishal` beside the copyright, with `Mishal` linking to `https://mishalabdullah.com` (`target="_blank"`, `rel="noopener noreferrer"`). The homepage shows the same compact byline in its intro stack and passes `showByline={false}` to the footer, so the byline is visible once on both `/` and `/wing` without duplicate links. On the homepage the wordmark is a plain `span` so the intro headline is the single `h1`; on `/wing` the wordmark is the back link and the product title is the `h1`.
- **Theme**: compact System / Light / Dark segmented radio control in the header. System follows the device live; the choice is stored in `localStorage` under `tnia-theme` with a `tnia-theme` cookie fallback. A small inline script in `Layout.astro` applies the theme before first paint; `ThemeSwitch.astro` handles selection, cross-tab `storage` sync, live system changes, and `pageshow` re-sync. Tokens use CSS `light-dark()` so System works without JavaScript. Light paper is `#f5f4ef`; dark paper is `#141412`.
- **Typography**: system sans stack (SF Pro / Helvetica Neue / Arial) and system monospace for commands and code. No bundled fonts for the landing page.
- **SEO/AEO/GEO**: `src/lib/site.ts` is the single source for the `https://tnia.xyz` origin (also imported by `astro.config.mjs` for Astro `site`), canonical routes (`/` and `/wing`), titles/descriptions, existing-branding Open Graph/Twitter image (`/wing-icon.png`, no generated cards), `WING_VERSION` (for the static download fallback), and the linked JSON-LD graph. Every page emits one safely serialized `application/ld+json` script with a linked `@graph` of `WebSite`, `Person` Mishal (`https://mishalabdullah.com`), the current `WebPage`, and Wing as a `SoftwareApplication` grounded in visible facts (no ratings, offers/pricing, license, or runtime-updated `softwareVersion`). `robots.txt`, `sitemap.xml`, and the experimental `llms.txt` are generated as static endpoints from the same route/page constants. Only the quiet catalog layout is styled; the answer sections are the existing fact rows plus a Platforms row, with stable IDs and no extra navigation chrome.

## Structure

- `src/pages/index.astro` — catalog homepage
- `src/pages/wing.astro` — Wing product page with linkable answer sections
- `src/pages/robots.txt.ts`, `src/pages/sitemap.xml.ts`, `src/pages/llms.txt.ts` — static crawl/answer files generated from shared route constants
- `src/lib/site.ts` — centralized origin, canonical routes, page metadata, version, linked JSON-LD builder, and safe JSON serializer
- `src/layouts/Layout.astro` — head, canonical/OG/Twitter metadata, JSON-LD, first-paint theme bootstrap
- `src/components/Header.astro` — small `Tnia` wordmark (`span` on home, `← Tnia` back link on `/wing`)
- `src/components/ThemeSwitch.astro` — accessible System/Light/Dark switch and persistence
- `src/components/WingDownloads.astro` — platform-aware release asset selector with static fallback links
- `src/components/Footer.astro` — minimal copyright and `Built by Mishal` external link (shown in footer on `/wing`; home keeps the byline in its intro stack)
- `src/styles/global.css` — light/dark tokens, reset, shared catalog styles
- `scripts/check-build.mjs` — dependency-free checks for built metadata, JSON-LD, references, crawl files, and content (`npm run check`)
- `public/favicon.svg` — small `t` tile that swaps with `prefers-color-scheme`
- `public/wing-icon.png` — native Wing app icon copied unchanged from `wing/src-tauri/icons/128x128@2x.png`; also the existing OG/Twitter image

## Product facts kept

Grounded in `wing/README.md` and the Wing source:

- **Goal framing**: there is no license file, so the site says `My goal: free and open source software for macOS, Windows, and Linux.` rather than claiming a released license. The headline, intro (`Use it if you want. Think you can do better? Fork them and prove it.`), byline, goal, and metadata are first-person singular and direct.
- **App type and platform**: Wing is a local desktop chat app built with Tauri. Tauri targets macOS, Windows, and Linux; Wing publishes installers for all three, but is developed and tested on macOS only today. Windows and Linux builds are not validated yet, and `/wing` states that caveat beside the platform list.
- **Supported CLIs and existing sign-ins**: Codex, Claude Code, Google Antigravity, and OpenCode.
- **Downloads**: `/wing` checks GitHub's latest stable release on page load. `src/components/WingDownloads.astro` supplies static fallback links for version `0.1.1` (from `WING_VERSION` in `src/lib/site.ts`) if JavaScript is disabled, GitHub is unavailable, or assets are incomplete.
- **Privacy and inference**: projects, chats, and history stay on your device; each CLI keeps its own credentials and sends requests directly to its provider. Wing does not run model inference itself; this is stated explicitly in `/wing#local-history`.
