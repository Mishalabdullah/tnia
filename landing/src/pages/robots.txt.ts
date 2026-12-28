import type { APIRoute } from 'astro';
import { canonicalUrl } from '../lib/site';

export const GET: APIRoute = () => {
  const body = ['User-agent: *', 'Allow: /', '', `Sitemap: ${canonicalUrl('/sitemap.xml')}`, ''].join('\n');

  return new Response(body, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
