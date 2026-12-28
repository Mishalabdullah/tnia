export const SITE_ORIGIN = 'https://tnia.xyz';
export const SITE_NAME = 'Tnia';
export const AUTHOR_NAME = 'Mishal';
export const AUTHOR_URL = 'https://mishalabdullah.com';
export const REPO_URL = 'https://github.com/Mishalabdullah/tnia';
export const WING_VERSION = '0.1.1';

export const ROUTES = {
  home: '/',
  wing: '/wing',
} as const;

export const PAGES = {
  home: {
    path: ROUTES.home,
    title: 'Tnia — Developer tools by Mishal',
    description:
      'I build tools for myself. Try Wing, a desktop chat app for Codex, Claude Code, Google Antigravity and OpenCode on macOS, Windows and Linux.',
  },
  wing: {
    path: ROUTES.wing,
    title: 'Wing — Desktop chat for AI command-line tools | Tnia',
    description:
      'Download Wing for macOS, Windows or Linux. Chat with Codex, Claude Code, Google Antigravity and OpenCode using your existing CLI sign-ins.',
  },
} as const;

export const OG_IMAGE = {
  path: '/wing-icon.png',
  alt: 'Wing app icon',
  width: 256,
  height: 256,
  type: 'image/png',
} as const;

export function canonicalUrl(path: string): string {
  return new URL(path, SITE_ORIGIN).href;
}

export const SITE_IDS = {
  website: `${SITE_ORIGIN}/#website`,
  person: `${SITE_ORIGIN}/#mishal`,
  wing: `${canonicalUrl(ROUTES.wing)}#software`,
} as const;

export function webPageId(path: string): string {
  return `${canonicalUrl(path)}#webpage`;
}

export interface PageMeta {
  path: string;
  title: string;
  description: string;
}

export function buildJsonLd(page: PageMeta) {
  const canonical = canonicalUrl(page.path);
  const pageId = webPageId(page.path);
  const isWingPage = page.path === ROUTES.wing;

  const webPage = {
    '@type': 'WebPage',
    '@id': pageId,
    url: canonical,
    name: page.title,
    description: page.description,
    inLanguage: 'en',
    isPartOf: { '@id': SITE_IDS.website },
    author: { '@id': SITE_IDS.person },
    ...(isWingPage
      ? {
          about: { '@id': SITE_IDS.wing },
          mainEntity: { '@id': SITE_IDS.wing },
        }
      : {
          about: { '@id': SITE_IDS.person },
          mentions: { '@id': SITE_IDS.wing },
        }),
  };

  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': SITE_IDS.website,
        url: canonicalUrl(ROUTES.home),
        name: SITE_NAME,
        description: PAGES.home.description,
        inLanguage: 'en',
        publisher: { '@id': SITE_IDS.person },
      },
      {
        '@type': 'Person',
        '@id': SITE_IDS.person,
        name: AUTHOR_NAME,
        url: AUTHOR_URL,
      },
      webPage,
      {
        '@type': 'SoftwareApplication',
        '@id': SITE_IDS.wing,
        name: 'Wing',
        description:
          'Wing is a local desktop chat app for Codex, Claude Code, Google Antigravity, and OpenCode, using existing CLI sign-ins. Projects and chat history stay on your device; each CLI sends requests directly to its provider.',
        url: canonicalUrl(ROUTES.wing),
        applicationCategory: 'DeveloperApplication',
        operatingSystem: 'macOS, Windows, Linux',
        downloadUrl: `${canonicalUrl(ROUTES.wing)}#download`,
        sameAs: REPO_URL,
        author: { '@id': SITE_IDS.person },
      },
    ],
  };
}

export function serializeJsonLd(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}
