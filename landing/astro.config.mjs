// @ts-check
import { defineConfig } from 'astro/config';
import { SITE_ORIGIN } from './src/lib/site.ts';

// https://astro.build/config
export default defineConfig({
  site: SITE_ORIGIN,
  devToolbar: {
    enabled: false,
  },
});
