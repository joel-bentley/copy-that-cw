import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build, type Plugin } from 'vite';
import { FakeCacheStorage, installServiceWorker, type FakeNetwork } from './fakeServiceWorker.ts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// Builds the real app once (same vite.config.ts as `npm run build`) and inspects the output.
const root = join(import.meta.dirname, '..');
let outDir: string;
const read = (file: string) => readFileSync(join(outDir, file));
const readText = (file: string) => read(file).toString('utf8');

// A production build into a fresh temp directory. (Vitest sets NODE_ENV=test, which would
// make Vite build with import.meta.env.PROD false.)
async function buildApp(plugins: Plugin[] = []): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), 'copy-that-build-'));
  const nodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    await build({ root, logLevel: 'silent', build: { outDir: dir, emptyOutDir: true }, plugins });
  } finally {
    process.env.NODE_ENV = nodeEnv;
  }
  return dir;
}

beforeAll(async () => {
  outDir = await buildApp();
}, 60_000);

// Width and height from a PNG's IHDR chunk.
function pngSize(png: Buffer): { width: number; height: number } {
  expect(png.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

// A path the page refers to (relative to the site, /copy-that-cw/...) as a file in the build output.
const builtFile = (href: string) => {
  expect(href.startsWith('/copy-that-cw/')).toBe(true);
  return href.slice('/copy-that-cw/'.length);
};

afterAll(() => rmSync(outDir, { recursive: true, force: true }));

describe('web app manifest', () => {
  it('names the app, launches standalone, and is scoped to /copy-that-cw/', () => {
    const manifest = JSON.parse(readText('manifest.webmanifest'));
    expect(manifest).toMatchObject({
      name: 'Copy That',
      short_name: 'Copy That',
      display: 'standalone',
      start_url: '/copy-that-cw/',
      scope: '/copy-that-cw/',
    });
  });

  it('has 192 and 512 px PNG icons, plus a maskable one, that exist at their declared sizes', () => {
    const manifest = JSON.parse(readText('manifest.webmanifest'));
    const icons: { src: string; sizes: string; type: string; purpose?: string }[] = manifest.icons;
    expect(icons.map((i) => i.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']));
    expect(icons.some((i) => i.purpose === 'maskable')).toBe(true);
    for (const icon of icons) {
      expect(icon.type).toBe('image/png');
      const [w, h] = icon.sizes.split('x').map(Number);
      expect(pngSize(read(builtFile(icon.src)))).toEqual({ width: w, height: h });
    }
  });
});

describe('index.html head', () => {
  const head = () => readText('index.html');
  const attr = (tag: string, name: string) => new RegExp(`${name}="([^"]*)"`).exec(tag)?.[1];
  const tagWith = (pattern: RegExp) => {
    const tag = head().match(/<(?:link|meta)\b[^>]*>/g)?.find((t) => pattern.test(t));
    expect(tag, String(pattern)).toBeDefined();
    return tag!;
  };

  it('links the manifest', () => {
    const link = tagWith(/rel="manifest"/);
    expect(read(builtFile(attr(link, 'href')!)).length).toBeGreaterThan(0);
  });

  it('links a 180 px Apple touch icon', () => {
    const link = tagWith(/rel="apple-touch-icon"/);
    expect(pngSize(read(builtFile(attr(link, 'href')!)))).toEqual({ width: 180, height: 180 });
  });

  it('launches full-screen from the iOS Home Screen with the name Copy That', () => {
    expect(attr(tagWith(/name="apple-mobile-web-app-capable"/), 'content')).toBe('yes');
    expect(attr(tagWith(/name="mobile-web-app-capable"/), 'content')).toBe('yes');
    expect(attr(tagWith(/name="apple-mobile-web-app-title"/), 'content')).toBe('Copy That');
  });
});

describe('service worker', () => {
  const origin = 'https://joel-bentley.github.io';
  // Every file in the build is served by the fake network, as GitHub Pages would.
  const network = (): FakeNetwork => {
    const files = readdirSync(outDir, { recursive: true, encoding: 'utf8' });
    return new Map(files.map((f) => [`${origin}/copy-that-cw/${f}`, () => read(f)]));
  };
  const sw = () => installServiceWorker(readText('sw.js'), { origin, scope: '/copy-that-cw/', network: network() });

  it('is registered by the built app', () => {
    const script = /src="\/copy-that-cw\/(assets\/[^"]+\.js)"/.exec(readText('index.html'))![1];
    expect(readText(script)).toContain('sw.js');
  });

  it('caches the app shell and every built file on install', async () => {
    const worker = sw();
    await worker.install();
    const cached = await worker.cachedUrls();
    const assets = readdirSync(join(outDir, 'assets')).map((f) => `${origin}/copy-that-cw/assets/${f}`);
    expect(cached).toEqual(
      expect.arrayContaining([
        `${origin}/copy-that-cw/`,
        `${origin}/copy-that-cw/manifest.webmanifest`,
        `${origin}/copy-that-cw/icons/apple-touch-icon.png`,
        ...assets,
      ]),
    );
  });

  it('caches every spoken-answer clip on install, as a file of its own, and serves it offline', async () => {
    const clipDir = join(root, 'src/browser/spoken-answers');
    const clips = readdirSync(clipDir).filter((f) => f.endsWith('.mp3'));
    expect(clips.length).toBeGreaterThan(0);
    const built = readdirSync(join(outDir, 'assets'));
    const worker = sw();
    await worker.install();
    await worker.activate();
    worker.goOffline();
    const cached = await worker.cachedUrls();
    for (const clip of clips) {
      // Not inlined into the script: a file in the build output, named for the clip.
      const asset = built.find((f) => f.startsWith(clip.replace(/\.mp3$/, '-')) && f.endsWith('.mp3'));
      expect(asset, clip).toBeDefined();
      const url = `${origin}/copy-that-cw/assets/${asset}`;
      expect(cached, clip).toContain(url);
      const res = await worker.fetch(url);
      expect(Buffer.from(await res!.arrayBuffer()).equals(readFileSync(join(clipDir, clip))), clip).toBe(true);
    }
  });

  it('serves the app offline once installed', async () => {
    const worker = sw();
    await worker.install();
    await worker.activate();
    worker.goOffline();
    const page = await worker.fetch(`${origin}/copy-that-cw/`, { mode: 'navigate' });
    expect(await page?.text()).toBe(readText('index.html'));
    const script = /src="\/copy-that-cw\/(assets\/[^"]+\.js)"/.exec(readText('index.html'))![1];
    const js = await worker.fetch(`${origin}/copy-that-cw/${script}`);
    expect(await js?.text()).toBe(readText(script));
  });

  it.each(['speech-test', 'audio-test', 'reaction-test'])('leaves the test page at /%s/ (inside its scope) to the network', async (page) => {
    const worker = sw();
    await worker.install();
    await worker.activate();
    for (const url of [
      `${origin}/copy-that-cw/${page}/`,
      `${origin}/copy-that-cw/${page}/index.html`,
      `${origin}/copy-that-cw/${page}`,
    ]) {
      expect(await worker.fetch(url, { mode: 'navigate' }), url).toBeUndefined();
    }
    expect(await worker.fetch(`${origin}/copy-that-cw/${page}/script.js`)).toBeUndefined();
    expect(await worker.cachedUrls()).not.toContainEqual(expect.stringContaining(page));
  });

  it('replaces the old version with a new deploy, which the next launch then gets', async () => {
    // A second deploy whose app code differs from the first build.
    const nextDir = await buildApp([
      {
        name: 'next-deploy',
        transform: (code, id) => (id.endsWith('/src/main.tsx') ? `${code}\nconsole.log('next deploy');` : undefined),
      },
    ]);
    try {
      const readNext = (f: string) => readFileSync(join(nextDir, f));
      const nextIndex = readNext('index.html').toString('utf8');
      expect(nextIndex).not.toBe(readText('index.html'));
      const nextSw = readNext('sw.js').toString('utf8');
      expect(nextSw).not.toBe(readText('sw.js'));

      // The first version is installed and running.
      const caches = new FakeCacheStorage();
      const first = installServiceWorker(readText('sw.js'), { origin, scope: '/copy-that-cw/', network: network(), caches });
      await first.install();
      await first.activate();

      // The browser's update check finds the new sw.js. It takes over without waiting for the app to close.
      const files = readdirSync(nextDir, { recursive: true, encoding: 'utf8' });
      const nextNetwork: FakeNetwork = new Map(files.map((f) => [`${origin}/copy-that-cw/${f}`, () => readNext(f)]));
      const next = installServiceWorker(nextSw, { origin, scope: '/copy-that-cw/', network: nextNetwork, caches });
      await next.install();
      expect(next.state.skippedWaiting).toBe(true);
      await next.activate();
      expect(next.state.claimed).toBe(true);

      // The next launch gets the new version, and the old version's cache is gone.
      next.goOffline();
      const page = await next.fetch(`${origin}/copy-that-cw/`, { mode: 'navigate' });
      expect(await page?.text()).toBe(nextIndex);
      expect(caches.stores.size).toBe(1);
    } finally {
      rmSync(nextDir, { recursive: true, force: true });
    }
  }, 60_000);
});
