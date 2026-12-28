import type { APIRoute } from 'astro';
import { AUTHOR_NAME, AUTHOR_URL, PAGES, REPO_URL, canonicalUrl } from '../lib/site';

export const GET: APIRoute = () => {
  const home = canonicalUrl(PAGES.home.path);
  const wing = canonicalUrl(PAGES.wing.path);
  const body = `# Tnia

> Personal site of Mishal, who builds tools for himself. It lists Wing, a local desktop chat app for the AI CLIs you already sign in to.

## Pages

- [Home](${home}): I build tools for myself. Use them if you want. Think you can do better? Fork them and prove it. My goal: free and open source software for macOS, Windows, and Linux.
- [Wing](${wing}): Wing is a local desktop chat app for the AI CLIs you already sign in to. Download installers and read product facts.

## Wing answers

- [What is Wing?](${wing}#what-is-wing): Wing is a local desktop chat app for the AI CLIs you already sign in to.
- [Supported CLIs](${wing}#supported-clis): Wing runs Codex, Claude Code, Google Antigravity, and OpenCode from the CLI tools installed in your terminal, using the sign-ins you already have.
- [Platforms](${wing}#platforms): Wing publishes installers for macOS (Apple silicon and Intel), Windows x64, and Linux x64. It is developed and tested on macOS today; Windows and Linux builds are not validated yet.
- [Local history vs. inference](${wing}#local-history): Wing stores projects and chat history on your device. It does not run model inference; each CLI keeps its own credentials and sends requests directly to its provider.
- [Downloads](${wing}#download): macOS, Windows, and Linux installers, release notes, and SHA-256 checksums via GitHub Releases.

## Links

- [${AUTHOR_NAME}](${AUTHOR_URL})
- [Tnia on GitHub](${REPO_URL})
`;

  return new Response(body, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
