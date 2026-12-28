#!/usr/bin/env node
/**
 * Dependency-free checks for the built static site in dist/.
 * Verifies metadata, linked JSON-LD, internal references, crawl files,
 * and the concise static product facts. Run after `npm run build`.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AUTHOR_NAME,
  AUTHOR_URL,
  OG_IMAGE,
  PAGES,
  REPO_URL,
  ROUTES,
  SITE_NAME,
  SITE_ORIGIN,
  WING_VERSION,
  buildJsonLd,
  canonicalUrl,
  webPageId,
} from '../src/lib/site.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const failures = [];
const passed = [];
let assertions = 0;

function check(condition, message) {
  assertions += 1;
  if (!condition) failures.push(message);
}

function equal(actual, expected, message) {
  assertions += 1;
  if (actual !== expected) {
    failures.push(`${message}\n    expected: ${JSON.stringify(expected)}\n    actual:   ${JSON.stringify(actual)}`);
  }
}

function group(name, fn) {
  const before = failures.length;
  try {
    fn();
  } catch (error) {
    failures.push(`${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (failures.length === before) passed.push(name);
}

function readFile(rel) {
  const file = path.join(dist, rel);
  check(existsSync(file), `dist/${rel} exists`);
  return existsSync(file) ? readFileSync(file, 'utf8') : '';
}

function decodeEntities(value) {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

function normalizeText(value) {
  return decodeEntities(value).replace(/\s+/g, ' ').trim();
}

function parseAttributes(tag) {
  const attrs = {};
  const body = tag.replace(/^<\w+/, '').replace(/\/?>$/, '');
  const re = /([:\w-]+)(?:="([^"]*)")?/g;
  let match;
  while ((match = re.exec(body))) {
    if (!match[1] || match[1] === '/') continue;
    attrs[match[1]] = match[2] === undefined ? '' : decodeEntities(match[2]);
  }
  return attrs;
}

function getTags(html, name) {
  const re = new RegExp(`<${name}\\b[^>]*>`, 'gi');
  return [...html.matchAll(re)].map((match) => parseAttributes(match[0]));
}

function getScripts(html) {
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  return [...html.matchAll(re)].map((match) => ({
    attrs: parseAttributes(`<script${match[1]}>`),
    content: match[2],
  }));
}

function getIds(html) {
  return new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((match) => decodeEntities(match[1])));
}

function getVisibleText(html) {
  const body = html.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i)?.[1] ?? html;
  return normalizeText(
    body
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
      .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, ' ')
      .replace(/<[^>]+>/g, ' '),
  );
}

function metaKey(attrs) {
  return attrs.property ?? attrs.name ?? attrs['http-equiv'] ?? attrs.charset ?? attrs.rel;
}

function metaValues(metas, key) {
  return metas.filter((attrs) => metaKey(attrs) === key).map((attrs) => attrs.content ?? '');
}

function findLocalTarget(url) {
  if (/^(?:[a-z]+:)?\/\//i.test(url)) {
    if (!url.startsWith(`${SITE_ORIGIN}/`) && url !== SITE_ORIGIN) return null;
    const parsed = new URL(url);
    return { file: parsed.pathname, hash: parsed.hash.slice(1) };
  }
  if (/^(?:mailto|tel|data|javascript):/i.test(url)) return null;
  if (url.startsWith('#')) return { file: null, hash: url.slice(1) };
  if (!url.startsWith('/')) return { file: url, hash: '' };
  const [beforeHash, hash = ''] = url.split('#');
  const [pathname] = beforeHash.split('?');
  return { file: pathname, hash };
}

function existsInDist(file) {
  const clean = decodeURIComponent(file.split('?')[0]);
  const rel = clean.replace(/^\/+/, '');
  const candidates = [];
  if (!rel) candidates.push('index.html');
  else {
    candidates.push(rel);
    if (!path.extname(rel)) candidates.push(`${rel}/index.html`);
    if (rel.endsWith('/')) candidates.push(`${rel}index.html`);
  }
  return candidates.some((candidate) => existsSync(path.join(dist, candidate)));
}

function resolveHtmlRel(file) {
  const clean = decodeURIComponent(file.split('?')[0]).replace(/^\/+/, '');
  if (!clean) return 'index.html';
  if (clean.endsWith('/')) return `${clean}index.html`;
  if (!path.extname(clean)) return `${clean}/index.html`;
  return clean;
}

const htmlFiles = {
  'index.html': readFile('index.html'),
  'wing/index.html': readFile('wing/index.html'),
};
const idsByFile = Object.fromEntries(
  Object.entries(htmlFiles).map(([file, html]) => [file, getIds(html)]),
);
const pages = [
  { key: 'home', ...PAGES.home, file: 'index.html' },
  { key: 'wing', ...PAGES.wing, file: 'wing/index.html' },
];

function checkLocalReferences(html, file, label) {
  const references = [
    ...getTags(html, 'a').map((attrs) => attrs.href).filter(Boolean),
    ...getTags(html, 'link').map((attrs) => attrs.href).filter(Boolean),
    ...getTags(html, 'img').map((attrs) => attrs.src).filter(Boolean),
    ...getTags(html, 'script').map((attrs) => attrs.src).filter(Boolean),
  ];

  for (const url of references) {
    const target = findLocalTarget(url);
    if (!target) continue;
    const targetFile = target.file ? resolveHtmlRel(target.file) : file;
    if (target.file) {
      check(existsInDist(target.file), `${label}: local reference ${url} resolves to a built file`);
    }
    if (target.hash && targetFile.endsWith('.html')) {
      const ids = idsByFile[targetFile];
      check(Boolean(ids), `${label}: hash target ${url} points to a built HTML page`);
      if (ids) check(ids.has(target.hash), `${label}: anchor ${url} resolves to an id`);
    }
  }

  for (const attrs of getTags(html, 'img')) {
    check(!/^https?:\/\//i.test(attrs.src ?? ''), `${label}: image ${attrs.src} is local`);
    check(Object.hasOwn(attrs, 'alt'), `${label}: image ${attrs.src} has an alt attribute`);
  }
  for (const attrs of getTags(html, 'script')) {
    if (attrs.src) check(!/^https?:\/\//i.test(attrs.src), `${label}: script ${attrs.src} is local`);
  }
  for (const attrs of getTags(html, 'link')) {
    if (attrs.rel === 'stylesheet' || attrs.rel === 'icon') {
      check(!/^https?:\/\//i.test(attrs.href ?? ''), `${label}: ${attrs.rel} ${attrs.href} is local`);
    }
  }
}

// 1. Metadata, JSON-LD, content, and internal references per page.
for (const page of pages) {
  group(`metadata and head (${page.path})`, () => {
    const html = htmlFiles[page.file];
    const head = html.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i)?.[1] ?? '';
    const metas = getTags(head, 'meta');
    const links = getTags(head, 'link');
    const scripts = getScripts(head);
    const title = normalizeText(head.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? '');
    const canonical = canonicalUrl(page.path);
    const ogImage = canonicalUrl(OG_IMAGE.path);

    check(/<html\b[^>]*\blang="en"/.test(html), `${page.path}: html lang is en`);
    check(/<meta\b[^>]*charset="utf-8"/i.test(head), `${page.path}: charset is utf-8`);
    check(metaValues(metas, 'viewport').length === 1, `${page.path}: viewport meta exists once`);
    equal(title, page.title, `${page.path}: title matches PAGES`);
    check(title.length > 0, `${page.path}: title is non-empty`);
    equal(metaValues(metas, 'description').length, 1, `${page.path}: one meta description`);
    equal(metaValues(metas, 'description')[0], page.description, `${page.path}: description matches PAGES`);
    check(page.description.length > 0, `${page.path}: description is non-empty`);

    const canonicals = links.filter((attrs) => (attrs.rel ?? '').split(/\s+/).includes('canonical'));
    equal(canonicals.length, 1, `${page.path}: one canonical link`);
    equal(canonicals[0]?.href, canonical, `${page.path}: canonical is centralized route`);
    check(canonical.startsWith(`${SITE_ORIGIN}/`), `${page.path}: canonical uses ${SITE_ORIGIN}`);

    equal(metaValues(metas, 'og:type')[0], 'website', `${page.path}: og:type`);
    equal(metaValues(metas, 'og:site_name')[0], SITE_NAME, `${page.path}: og:site_name`);
    equal(metaValues(metas, 'og:title')[0], page.title, `${page.path}: og:title`);
    equal(metaValues(metas, 'og:description')[0], page.description, `${page.path}: og:description`);
    equal(metaValues(metas, 'og:url')[0], canonical, `${page.path}: og:url`);
    equal(metaValues(metas, 'og:image')[0], ogImage, `${page.path}: og:image is existing branding`);
    equal(metaValues(metas, 'og:image:type')[0], OG_IMAGE.type, `${page.path}: og:image:type`);
    equal(metaValues(metas, 'og:image:width')[0], String(OG_IMAGE.width), `${page.path}: og:image:width`);
    equal(metaValues(metas, 'og:image:height')[0], String(OG_IMAGE.height), `${page.path}: og:image:height`);
    check((metaValues(metas, 'og:image:alt')[0] ?? '').length > 0, `${page.path}: og:image:alt is set`);

    equal(metaValues(metas, 'twitter:card')[0], 'summary', `${page.path}: twitter:card`);
    equal(metaValues(metas, 'twitter:title')[0], page.title, `${page.path}: twitter:title`);
    equal(metaValues(metas, 'twitter:description')[0], page.description, `${page.path}: twitter:description`);
    equal(metaValues(metas, 'twitter:image')[0], ogImage, `${page.path}: twitter:image`);
    check((metaValues(metas, 'twitter:image:alt')[0] ?? '').length > 0, `${page.path}: twitter:image:alt is set`);
    check(
      metas.filter((attrs) => metaKey(attrs) === 'description').length === 1,
      `${page.path}: no duplicate description metadata`,
    );

    equal(metaValues(metas, 'color-scheme')[0], 'light dark', `${page.path}: color-scheme metadata`);
    equal(
      metaValues(metas, 'theme-color')[0],
      '#f5f4ef',
      `${page.path}: theme-color fallback metadata`,
    );
    check(
      scripts.some((script) => script.attrs.type !== 'application/ld+json' && script.content.includes('tnia-theme')),
      `${page.path}: first-paint theme script is present`,
    );

    const themeInputs = getTags(html, 'input').filter((attrs) => attrs.name === 'tnia-theme');
    equal(
      themeInputs.map((attrs) => attrs.value).join(','),
      'system,light,dark',
      `${page.path}: System/Light/Dark theme inputs are present`,
    );
  });

  group(`JSON-LD (${page.path})`, () => {
    const html = htmlFiles[page.file];
    const scripts = getScripts(html).filter((script) => script.attrs.type === 'application/ld+json');
    equal(scripts.length, 1, `${page.path}: one JSON-LD script`);
    const raw = scripts[0]?.content ?? '';
    check(raw.length > 0, `${page.path}: JSON-LD is non-empty`);
    check(!raw.includes('<') && !raw.includes('>'), `${page.path}: JSON-LD escapes angle brackets safely`);
    check(!/<\/script/i.test(raw), `${page.path}: JSON-LD cannot close its script tag`);

    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      failures.push(`${page.path}: JSON-LD parses (${error instanceof Error ? error.message : error})`);
      return;
    }
    equal(parsed['@context'], 'https://schema.org', `${page.path}: schema.org context`);
    assert.deepStrictEqual(parsed, buildJsonLd(page), `${page.path}: JSON-LD matches page metadata builder`);

    const nodes = Array.isArray(parsed['@graph']) ? parsed['@graph'] : [];
    const byType = new Map();
    const byId = new Map();
    for (const node of nodes) {
      check(typeof node['@id'] === 'string' && node['@id'].startsWith(`${SITE_ORIGIN}/`), `${page.path}: node has centralized @id`);
      check(!byId.has(node['@id']), `${page.path}: @id ${node['@id']} is unique`);
      byId.set(node['@id'], node);
      byType.set(node['@type'], node);
    }
    for (const type of ['WebSite', 'Person', 'WebPage', 'SoftwareApplication']) {
      check(byType.has(type), `${page.path}: JSON-LD includes ${type}`);
    }

    const refs = [];
    const visit = (value) => {
      if (Array.isArray(value)) value.forEach(visit);
      else if (value && typeof value === 'object') {
        const keys = Object.keys(value);
        if (keys.length === 1 && keys[0] === '@id') refs.push(value['@id']);
        else Object.values(value).forEach(visit);
      }
    };
    visit(parsed);
    for (const ref of refs) {
      check(byId.has(ref), `${page.path}: JSON-LD reference ${ref} resolves within the graph`);
    }

    const website = byType.get('WebSite');
    const person = byType.get('Person');
    const webPage = byType.get('WebPage');
    const app = byType.get('SoftwareApplication');
    equal(person?.name, AUTHOR_NAME, `${page.path}: Person name is Mishal`);
    equal(person?.url, AUTHOR_URL, `${page.path}: Person url is personal website`);
    equal(website?.url, canonicalUrl(ROUTES.home), `${page.path}: WebSite url is origin home`);
    equal(website?.name, SITE_NAME, `${page.path}: WebSite name is Tnia`);
    equal(webPage?.['@id'], webPageId(page.path), `${page.path}: WebPage @id`);
    equal(webPage?.url, canonicalUrl(page.path), `${page.path}: WebPage url`);
    equal(webPage?.name, page.title, `${page.path}: WebPage name matches title`);
    equal(webPage?.description, page.description, `${page.path}: WebPage description matches metadata`);
    equal(webPage?.isPartOf?.['@id'], website?.['@id'], `${page.path}: WebPage isPartOf WebSite`);
    equal(webPage?.author?.['@id'], person?.['@id'], `${page.path}: WebPage author links Person`);
    equal(app?.name, 'Wing', `${page.path}: SoftwareApplication is Wing`);
    equal(app?.url, canonicalUrl(ROUTES.wing), `${page.path}: SoftwareApplication url is /wing`);
    equal(app?.author?.['@id'], person?.['@id'], `${page.path}: SoftwareApplication author links Person`);
    check(
      !Object.hasOwn(app ?? {}, 'softwareVersion'),
      `${page.path}: SoftwareApplication omits runtime-updated softwareVersion`,
    );
    for (const os of ['macOS', 'Windows', 'Linux']) {
      check((app?.operatingSystem ?? '').includes(os), `${page.path}: SoftwareApplication operatingSystem includes ${os}`);
    }
    for (const cli of ['Codex', 'Claude Code', 'Google Antigravity', 'OpenCode']) {
      check((app?.description ?? '').includes(cli), `${page.path}: SoftwareApplication description mentions ${cli}`);
    }

    const forbiddenKeys = new Set([
      'offers',
      'aggregateRating',
      'review',
      'price',
      'priceCurrency',
      'license',
      'isFree',
      'ratingValue',
      'ratingCount',
      'award',
    ]);
    const findForbidden = (value, pathParts = []) => {
      if (Array.isArray(value)) return value.flatMap((item, i) => findForbidden(item, [...pathParts, i]));
      if (!value || typeof value !== 'object') return [];
      return Object.entries(value).flatMap(([key, child]) => [
        ...(forbiddenKeys.has(key) ? [pathParts.concat(key).join('.')] : []),
        ...findForbidden(child, [...pathParts, key]),
      ]);
    };
    const forbidden = findForbidden(parsed);
    check(forbidden.length === 0, `${page.path}: JSON-LD has no invented offers, ratings, or license (${forbidden.join(', ')})`);
  });

  group(`local references (${page.path})`, () => {
    checkLocalReferences(htmlFiles[page.file], page.file, page.path);
  });
}

group('home content and voice', () => {
  const html = htmlFiles['index.html'];
  const text = getVisibleText(html);
  const h1s = [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map((match) => normalizeText(match[1]));
  equal(h1s.length, 1, 'home: exactly one h1');
  equal(h1s[0], 'I build tools for myself.', 'home: headline remains personal h1');
  for (const phrase of [
    'Use them if you want. Think you can do better? Fork them and prove it.',
    'My goal: free and open source software for macOS, Windows, and Linux.',
    'Desktop chat for your AI CLIs, with LaTeX equations, charts, and interactive calculators.',
    'Wing',
    'Tools',
  ]) {
    check(text.includes(phrase), `home: visible copy includes "${phrase}"`);
  }
  const anchors = getTags(html, 'a');
  check(anchors.some((attrs) => attrs.href === ROUTES.wing), 'home: Wing row links to /wing');
  const authorLinks = anchors.filter((attrs) => attrs.href === AUTHOR_URL);
  equal(authorLinks.length, 1, 'home: byline appears once');
  equal(authorLinks[0]?.target, '_blank', 'home: byline opens personal site in new tab');
  check((authorLinks[0]?.rel ?? '').includes('noopener') && (authorLinks[0]?.rel ?? '').includes('noreferrer'), 'home: byline rel is safe');
  const img = getTags(html, 'img').find((attrs) => attrs.src === '/wing-icon.png');
  check(Boolean(img), 'home: Wing icon uses existing asset');
  check(existsSync(path.join(dist, 'wing-icon.png')), 'home: Wing icon is present in dist');
});

group('wing content, downloads, and answer sections', () => {
  const html = htmlFiles['wing/index.html'];
  const text = getVisibleText(html);
  const h1s = [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/gi)].map((match) => normalizeText(match[1]));
  equal(h1s.length, 1, 'wing: exactly one h1');
  equal(h1s[0], 'Wing', 'wing: h1 is Wing');

  for (const phrase of [
    'Interactive calculators',
    'LaTeX equations',
    'Charts and tables',
    'Markdown and code',
    'Quick chat on macOS',
    'Supported CLIs',
    'Codex',
    'Claude Code',
    'Google Antigravity',
    'OpenCode',
    'Platforms',
    'macOS (Apple silicon and Intel)',
    'Windows x64',
    'Linux x64',
    'Windows and Linux builds are not validated yet.',
    'Local history vs. inference',
    'Wing stores projects and chat history on your device.',
    'It does not run model inference: each CLI keeps its own credentials and sends requests directly to its provider.',
    'View on GitHub',
  ]) {
    check(text.includes(phrase), `wing: visible copy includes "${phrase}"`);
  }

  const ids = getIds(html);
  for (const id of ['what-is-wing', 'supported-clis', 'platforms', 'local-history', 'download', 'wing-downloads-title']) {
    check(ids.has(id), `wing: linkable section #${id} exists`);
  }

  const anchors = getTags(html, 'a');
  const authorLinks = anchors.filter((attrs) => attrs.href === AUTHOR_URL);
  equal(authorLinks.length, 1, 'wing: byline appears once');
  equal(authorLinks[0]?.target, '_blank', 'wing: byline opens personal site in new tab');
  check((authorLinks[0]?.rel ?? '').includes('noopener') && (authorLinks[0]?.rel ?? '').includes('noreferrer'), 'wing: byline rel is safe');
  check(anchors.some((attrs) => attrs.href === REPO_URL), 'wing: View on GitHub links repository');

  const hrefs = anchors.map((attrs) => attrs.href ?? '');
  const assetBase = `${REPO_URL}/releases/download/v${WING_VERSION}`;
  const expectedAssets = [
    `Wing-${WING_VERSION}-macOS-universal.dmg`,
    `Wing-${WING_VERSION}-Windows-x64.exe`,
    `Wing-${WING_VERSION}-Windows-x64.msi`,
    `Wing-${WING_VERSION}-Linux-x64.AppImage`,
    `Wing-${WING_VERSION}-Linux-x64.deb`,
    `Wing-${WING_VERSION}-Linux-x64.rpm`,
    'SHA256SUMS.txt',
  ];
  for (const asset of expectedAssets) {
    const expectedHref = asset === 'SHA256SUMS.txt' ? `${assetBase}/${asset}` : `${assetBase}/${asset}?download=1`;
    check(hrefs.includes(expectedHref), `wing: download link ${asset} present`);
  }
  check(hrefs.includes(`${REPO_URL}/releases/tag/v${WING_VERSION}`), 'wing: release notes link present');
  check(hrefs.every((href) => !href.includes('http://')), 'wing: no insecure download links');
  const downloadLinks = hrefs.filter((href) => href.includes('/releases/download/'));
  equal(downloadLinks.length, 7, 'wing: all seven release assets are linked');
  check(downloadLinks.every((href) => href.startsWith(`${assetBase}/`)), 'wing: download links use current release version');

  const platformInputs = getTags(html, 'input').filter((attrs) => attrs.name === 'wing-platform');
  equal(platformInputs.map((attrs) => attrs.value).join(','), 'macos,windows,linux', 'wing: platform selector offers macOS, Windows, Linux');
  equal(platformInputs.filter((attrs) => Object.hasOwn(attrs, 'checked')).length, 1, 'wing: macOS is the default checked platform');
  check(html.includes('data-wing-downloads'), 'wing: static downloads component is present');
  check(text.includes(`Version ${WING_VERSION}`), 'wing: visible version matches download links');
  check(text.includes('Unsigned and unnotarized.'), 'wing: unsigned build warning remains visible');
  check(text.includes('SHA-256 checksums'), 'wing: checksums link remains visible');
  check(text.includes('Other formats') && text.includes('MSI') && text.includes('DEB') && text.includes('RPM'), 'wing: fallback alternate formats remain visible without JavaScript');
});

group('search and crawler files', () => {
  const robots = readFile('robots.txt');
  const sitemap = readFile('sitemap.xml');
  const llms = readFile('llms.txt');

  const expectedRobots = `User-agent: *\nAllow: /\n\nSitemap: ${canonicalUrl('/sitemap.xml')}\n`;
  equal(robots, expectedRobots, 'robots.txt allows crawling and points at the centralized sitemap');

  check(sitemap.startsWith('<?xml version="1.0" encoding="UTF-8"?>'), 'sitemap.xml has XML declaration');
  check(sitemap.includes('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'), 'sitemap.xml has sitemap namespace');
  check(sitemap.trimEnd().endsWith('</urlset>'), 'sitemap.xml closes urlset');
  const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);
  assert.deepStrictEqual(
    locs,
    [canonicalUrl(ROUTES.home), canonicalUrl(ROUTES.wing)],
    'sitemap.xml lists exactly the canonical home and Wing routes',
  );
  check(
    !sitemap.includes('localhost') &&
      locs.every((loc) => loc.startsWith(`${SITE_ORIGIN}/`)),
    'sitemap.xml uses only https canonical URLs',
  );

  check(llms.startsWith('# Tnia\n'), 'llms.txt starts with site heading');
  check(/\n> .+/.test(llms), 'llms.txt has a summary blockquote');
  check(Buffer.byteLength(llms) <= 4096, 'llms.txt stays concise (<= 4 KB)');
  check(!llms.includes('localhost'), 'llms.txt has no localhost references');
  check(llms.includes(canonicalUrl(ROUTES.home)) && llms.includes(canonicalUrl(ROUTES.wing)), 'llms.txt links both pages');
  for (const fragment of ['what-is-wing', 'supported-clis', 'platforms', 'local-history', 'download']) {
    check(llms.includes(`${canonicalUrl(ROUTES.wing)}#${fragment}`), `llms.txt links /wing#${fragment}`);
  }
  for (const phrase of [
    AUTHOR_URL,
    REPO_URL,
    ...['Codex', 'Claude Code', 'Google Antigravity', 'OpenCode'],
    'macOS (Apple silicon and Intel)',
    'Windows x64',
    'Linux x64',
    'not validated yet',
    'does not run model inference',
    'SHA-256 checksums',
  ]) {
    check(llms.includes(phrase), `llms.txt mentions ${phrase}`);
  }

  const llmsLinks = [...llms.matchAll(/\]\(([^)]+)\)/g)].map((match) => match[1]);
  for (const url of llmsLinks) {
    if (url === AUTHOR_URL || url === REPO_URL) continue;
    const target = findLocalTarget(url);
    if (!target) {
      failures.push(`llms.txt: unexpected external link ${url}`);
      continue;
    }
    check(existsInDist(target.file ?? '/'), `llms.txt: link ${url} resolves to built file`);
    if (target.hash) {
      const rel = resolveHtmlRel(target.file ?? '/');
      check(idsByFile[rel]?.has(target.hash), `llms.txt: anchor ${url} resolves to an id`);
    }
  }
});

group('static CSS and absence of external resources', () => {
  const htmlCombined = Object.values(htmlFiles).join('\n');
  check(!/fonts\.googleapis|fonts\.gstatic|@font-face/i.test(htmlCombined), 'no external font requests');
  const cssLinks = new Set(
    Object.values(htmlFiles).flatMap((html) =>
      getTags(html, 'link')
        .filter((attrs) => attrs.rel === 'stylesheet')
        .map((attrs) => attrs.href),
    ),
  );
  for (const href of cssLinks) {
    check(existsInDist(href), `stylesheet ${href} exists in dist`);
    if (existsInDist(href)) {
      const css = readFile(resolveHtmlRel(href));
      check(!/https?:\/\//i.test(css), `stylesheet ${href} has no external URLs`);
      check(!/@import/i.test(css), `stylesheet ${href} has no imports`);
    }
  }
});

if (failures.length > 0) {
  console.error(`Build checks failed (${failures.length} of ${assertions}):\n`);
  for (const failure of failures) console.error(`  ✗ ${failure}`);
  process.exit(1);
}

console.log(`✓ Build checks passed: ${assertions} assertions`);
for (const name of passed) console.log(`  ✓ ${name}`);
