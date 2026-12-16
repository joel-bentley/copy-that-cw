import { runInNewContext } from 'node:vm';

/** Test support: runs a service worker script against an in-memory network and Cache Storage. */

export type FakeNetwork = Map<string, () => Uint8Array>;

type Listener = (event: any) => void;

class FakeCache {
  readonly entries = new Map<string, { body: ArrayBuffer; status: number; headers: [string, string][] }>();
  constructor(private readonly storage: FakeCacheStorage) {}

  async match(req: Request | string, options?: { ignoreSearch?: boolean }): Promise<Response | undefined> {
    const url = new URL(typeof req === 'string' ? req : req.url);
    if (options?.ignoreSearch) url.search = '';
    const hit = this.entries.get(url.href);
    return hit && new Response(hit.body.slice(0), { status: hit.status, headers: hit.headers });
  }
  async put(req: Request | string, res: Response): Promise<void> {
    const url = typeof req === 'string' ? req : req.url;
    this.entries.set(new URL(url).href, { body: await res.arrayBuffer(), status: res.status, headers: [...res.headers] });
  }
  async addAll(reqs: (Request | string)[]): Promise<void> {
    const responses = await Promise.all(
      reqs.map(async (r) => {
        const req = typeof r === 'string' ? new Request(r) : r;
        const res = await this.storage.doFetch(req);
        if (!res.ok) throw new TypeError(`addAll: ${req.url} ${res.status}`);
        return [req, res] as const;
      }),
    );
    for (const [req, res] of responses) await this.put(req, res);
  }
  async keys(): Promise<Request[]> {
    return [...this.entries.keys()].map((u) => new Request(u));
  }
}

export class FakeCacheStorage {
  readonly stores = new Map<string, FakeCache>();
  /** The network of the worker currently using this storage. */
  doFetch: (req: Request) => Promise<Response> = async () => {
    throw new TypeError('no network');
  };
  async open(name: string): Promise<FakeCache> {
    if (!this.stores.has(name)) this.stores.set(name, new FakeCache(this));
    return this.stores.get(name)!;
  }
  async keys(): Promise<string[]> {
    return [...this.stores.keys()];
  }
  async delete(name: string): Promise<boolean> {
    return this.stores.delete(name);
  }
  async match(req: Request | string, options?: { ignoreSearch?: boolean }): Promise<Response | undefined> {
    for (const cache of this.stores.values()) {
      const hit = await cache.match(req, options);
      if (hit) return hit;
    }
    return undefined;
  }
}

export function installServiceWorker(
  code: string,
  options: { origin: string; scope: string; network: FakeNetwork; caches?: FakeCacheStorage },
) {
  let online = true;
  const requested: string[] = [];
  const doFetch = async (input: Request | string): Promise<Response> => {
    const req = typeof input === 'string' ? new Request(input) : input;
    if (!online) throw new TypeError('Failed to fetch (offline)');
    requested.push(req.url);
    const url = new URL(req.url);
    url.search = '';
    let body = options.network.get(url.href);
    // GitHub Pages serves a directory's index.html.
    if (!body && url.pathname.endsWith('/')) body = options.network.get(url.href + 'index.html');
    return body ? new Response(body().slice()) : new Response('Not found', { status: 404 });
  };
  const caches = options.caches ?? new FakeCacheStorage();
  caches.doFetch = doFetch;
  const listeners = new Map<string, Listener[]>();
  const state = { skippedWaiting: false, claimed: false };
  const self = {
    location: new URL(options.origin + options.scope + 'sw.js'),
    registration: { scope: options.origin + options.scope },
    addEventListener: (type: string, l: Listener) => listeners.set(type, [...(listeners.get(type) ?? []), l]),
    skipWaiting: async () => {
      state.skippedWaiting = true;
    },
    clients: {
      claim: async () => {
        state.claimed = true;
      },
    },
  };
  runInNewContext(code, { self, caches, fetch: doFetch, Request, Response, URL, console });

  const extendable = async (type: string) => {
    const pending: Promise<unknown>[] = [];
    for (const l of listeners.get(type) ?? []) l({ waitUntil: (p: Promise<unknown>) => pending.push(p) });
    await Promise.all(pending);
  };

  return {
    state,
    caches,
    /** URLs the worker fetched from the network. */
    requested,
    install: () => extendable('install'),
    activate: () => extendable('activate'),
    goOffline: () => {
      online = false;
    },
    async cachedUrls(): Promise<string[]> {
      const urls: string[] = [];
      for (const cache of caches.stores.values()) urls.push(...cache.entries.keys());
      return urls;
    },
    /** The worker's response, or undefined if it let the browser handle the request itself. */
    async fetch(url: string, init: { mode?: 'navigate' } = {}): Promise<Response | undefined> {
      const request = new Request(url);
      Object.defineProperty(request, 'mode', { value: init.mode ?? 'cors' });
      let response: Promise<Response> | undefined;
      for (const l of listeners.get('fetch') ?? []) {
        l({
          request,
          respondWith: (r: Response | Promise<Response>) => {
            if (response) throw new Error('respondWith called twice');
            response = Promise.resolve(r);
          },
          waitUntil: () => {},
        });
      }
      return response;
    },
  };
}
