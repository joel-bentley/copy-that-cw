import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin, ResolvedConfig } from 'vite';
import { ICON_BACKGROUND, renderIcon } from './icon.ts';
import { renderServiceWorker } from './serviceWorker.ts';

const APP_NAME = 'Copy That';
const MANIFEST = 'manifest.webmanifest';
const SERVICE_WORKER = 'sw.js';
// Test pages published inside the app's scope by .github/workflows/pages.yml; the service worker leaves them alone.
const TEST_PAGES = ['speech-test/', 'audio-test/', 'reaction-test/'];
const APPLE_TOUCH_ICON = 'icons/apple-touch-icon.png';
const ICONS = { 'icons/icon-192.png': 192, 'icons/icon-512.png': 512, [APPLE_TOUCH_ICON]: 180 };

/** Makes the app installable and offline-ready: manifest, icons, head tags and service worker. */
export function pwa(): Plugin {
  let config: ResolvedConfig;
  return {
    name: 'copy-that-pwa',
    apply: 'build',
    enforce: 'post',
    configResolved(resolved) {
      config = resolved;
    },
    transformIndexHtml() {
      const base = config.base;
      return [
        { tag: 'link', attrs: { rel: 'manifest', href: base + MANIFEST }, injectTo: 'head' },
        { tag: 'link', attrs: { rel: 'apple-touch-icon', href: base + APPLE_TOUCH_ICON }, injectTo: 'head' },
        { tag: 'meta', attrs: { name: 'theme-color', content: ICON_BACKGROUND }, injectTo: 'head' },
        { tag: 'meta', attrs: { name: 'mobile-web-app-capable', content: 'yes' }, injectTo: 'head' },
        { tag: 'meta', attrs: { name: 'apple-mobile-web-app-capable', content: 'yes' }, injectTo: 'head' },
        { tag: 'meta', attrs: { name: 'apple-mobile-web-app-title', content: APP_NAME }, injectTo: 'head' },
      ];
    },
    generateBundle() {
      const base = config.base;
      for (const [fileName, size] of Object.entries(ICONS)) {
        this.emitFile({ type: 'asset', fileName, source: renderIcon(size) });
      }
      const manifest = {
        name: APP_NAME,
        short_name: APP_NAME,
        display: 'standalone',
        start_url: base,
        scope: base,
        background_color: ICON_BACKGROUND,
        theme_color: ICON_BACKGROUND,
        icons: [
          { src: base + 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: base + 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          // The mark sits inside the maskable safe zone, so the same image serves both purposes.
          { src: base + 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      };
      this.emitFile({ type: 'asset', fileName: MANIFEST, source: JSON.stringify(manifest, null, 2) });
    },
    // Once every plugin has finished, so the bundle holds the final index.html and every asset.
    writeBundle: {
      order: 'post',
      handler(options, bundle) {
        // The cache is named for a hash of the whole build, so any change makes a new sw.js,
        // which the browser installs on its next update check.
        const files = Object.keys(bundle)
          .filter((f) => !f.endsWith('.map'))
          .sort();
        const hash = createHash('sha256');
        for (const f of files) {
          const out = bundle[f];
          hash.update(f).update(out.type === 'chunk' ? out.code : out.source);
        }
        const precache = ['./', ...files.filter((f) => f !== 'index.html')];
        const source = renderServiceWorker({ version: hash.digest('hex').slice(0, 16), precache, bypass: TEST_PAGES });
        writeFileSync(join(options.dir ?? config.build.outDir, SERVICE_WORKER), source);
      },
    },
  };
}
