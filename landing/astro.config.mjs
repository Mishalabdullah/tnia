// @ts-check
import { defineConfig } from 'astro/config';
import { buildWingDemo } from './scripts/build-wing-demo.mjs';

// https://astro.build/config
export default defineConfig({
  devToolbar: {
    enabled: false,
  },
  integrations: [
    {
      name: 'wing-demo',
      hooks: {
        async 'astro:config:setup'() {
          await buildWingDemo();
        },
      },
    },
  ],
});
