import { beforeEach, describe, expect, it, vi } from 'vitest';

// The client runs against a fake phone: storage in a Map, React hooks that run once, and a fetch each test sets.
const phone = vi.hoisted(() => ({ store: new Map<string, string>(), states: [] as { v: unknown }[] }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: {
  getItem: async (k: string) => phone.store.get(k) ?? null,
  setItem: async (k: string, v: string) => { phone.store.set(k, v); },
  removeItem: async (k: string) => { phone.store.delete(k); },
  getAllKeys: async () => [...phone.store.keys()],
  multiRemove: async (ks: string[]) => { for (const k of ks) phone.store.delete(k); },
} }));
vi.mock('expo-secure-store', () => ({}));
vi.mock('expo-file-system', () => ({ File: class {} }));
vi.mock('expo-router', () => ({ useFocusEffect: (cb: () => unknown) => { cb(); } }));
vi.mock('react-native', () => ({ AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) }, Platform: { OS: 'ios' } }));
vi.mock('react', () => ({
  useState: (init: unknown) => {
    const box = { v: typeof init === 'function' ? (init as () => unknown)() : init };
    phone.states.push(box);
    return [box.v, (u: unknown) => { box.v = typeof u === 'function' ? (u as (s: unknown) => unknown)(box.v) : u; }];
  },
  useRef: (v: unknown) => ({ current: v }),
  useCallback: (f: unknown) => f,
  useEffect: () => {},
}));

type Client = typeof import('./client');
let c: Client;
const tick = () => new Promise((r) => setTimeout(r, 5));
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });
const queued = async () => (await c.queuedJobs()).map((j) => `${j.method} ${j.path}`);
/** Every request the fake server saw, as "METHOD /path?query". */
let seen: string[];
function serve(answer: (method: string, path: string, body: unknown) => Response | Promise<Response>) {
  seen = [];
  globalThis.fetch = vi.fn(async (u: string | URL | Request, init?: RequestInit) => {
    const { pathname, search } = new URL(String(u));
    const method = init?.method ?? 'GET';
    seen.push(`${method} ${pathname.replace(/^\/api/, '')}${search}`);
    return answer(method, pathname.replace(/^\/api/, ''), init?.body ? JSON.parse(String(init.body)) : undefined);
  }) as typeof fetch;
}

beforeEach(async () => {
  vi.resetModules();
  phone.store.clear();
  phone.states.length = 0;
  c = await import('./client');
  c.setConnection({ url: 'https://homeserver.tail.ts.net', token: 't' });
});

describe('offline queue', () => {
  it('turns down a change the server keeps failing on, so the ones after it still go', async () => {
    serve((_m, path) => (path === '/workouts/w1' ? json({ detail: 'Internal Server Error' }, 500) : json({ ok: true })));
    const done: [string, string | undefined][] = [];
    c.onJobDone((job, refused) => { done.push([job.path, refused]); });
    expect(await c.api.offline('PUT', '/workouts/w1', { sets: [] })).toBe(false);
    expect(await c.api.offline('PUT', '/meals/m1', {})).toBe(false);
    for (let i = 0; i < 2; i++) await c.flushQueue(); // each offline call tried it too
    expect(await queued()).toEqual(['PUT /workouts/w1', 'PUT /meals/m1']);
    expect(JSON.parse(phone.store.get('raven.queue')!)[0].tries).toBe(4); // kept with the job, across launches
    await c.flushQueue();
    expect(await queued()).toEqual([]);
    expect(seen.filter((s) => s === 'PUT /meals/m1')).toHaveLength(1);
    expect(done).toEqual([['/workouts/w1', 'Internal Server Error'], ['/meals/m1', undefined]]);
    expect((await c.loadRefused()).map((r) => r.path)).toEqual(['/workouts/w1']);
  });

  it('keeps waiting through no signal, a sign-in problem and a server that is down', async () => {
    let answer: () => Response = () => { throw new TypeError('Network request failed'); };
    serve(() => answer());
    await c.api.offline('PUT', '/meals/m1', {});
    for (const status of [0, 401, 502, 503, 504]) {
      if (status) answer = () => json({ detail: 'no' }, status);
      for (let i = 0; i < 6; i++) await c.flushQueue();
    }
    expect(await queued()).toEqual(['PUT /meals/m1']);
    expect(await c.loadRefused()).toEqual([]);
    answer = () => json({ ok: true });
    await c.flushQueue();
    expect(await queued()).toEqual([]);
  });
});

describe('disconnect', () => {
  it("doesn't let a send that was under way put the old queue back", async () => {
    c.setConnection(null);
    await c.api.offline('PUT', '/meals/a', {});
    await c.api.offline('PUT', '/meals/b', {});
    c.setConnection({ url: 'https://homeserver.tail.ts.net', token: 't' });
    let release!: () => void;
    globalThis.fetch = vi.fn(() => new Promise<Response>((r) => { release = () => r(json({ ok: true })); })) as typeof fetch;
    const done: string[] = [];
    c.onJobDone((job) => { done.push(job.path); });
    const flush = c.flushQueue();
    await tick();
    await c.clearCache();
    c.setConnection(null);
    release();
    await flush;
    expect(phone.store.has('raven.queue')).toBe(false);
    expect(await c.queuedJobs()).toEqual([]);
    expect(done).toEqual([]);
  });
});

describe('cached reads', () => {
  it('keeps one copy per path and query, whatever the server is called', async () => {
    c.setConnection({ url: 'https://apibox.tail.ts.net/', token: 't' });
    serve((_m, path) => json({ path }));
    c.useQuery('/exercises');
    c.useQuery('/today', { date: '2026-12-22', hour: 9 }, ['date']);
    c.useQuery('/stack', { date: '2026-12-22' });
    await tick();
    expect([...phone.store.keys()].sort()).toEqual(['raven.cache:/exercises', 'raven.cache:/stack?date=2026-12-22', 'raven.cache:/today?date=2026-12-22']);
    expect(seen).toContain('GET /today?date=2026-12-22&hour=9');
  });
});

describe('what stays on the phone', () => {
  it("doesn't save searches", async () => {
    serve(() => json([{ id: 'x' }]));
    for (const q of ['ch', 'chi', 'chicken']) c.useQuery('/foods', { q, limit: 12 });
    c.useQuery('/library', { q: 'sleep' });
    c.useQuery('/library');
    await tick();
    expect([...phone.store.keys()]).toEqual(['raven.cache:/library']);
  });

  it('forgets every saved copy on disconnect', async () => {
    serve(() => json([]));
    c.useQuery('/exercises');
    c.useQuery('/meals', { start: '2026-12-22', end: '2026-12-22' });
    phone.store.set('raven.profile', '{}');
    await tick();
    await c.clearCache();
    expect([...phone.store.keys()]).toEqual(['raven.profile']);
  });

  it('drops days more than a month old', async () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 22, 9), toFake: ['Date'] });
    try {
      for (const k of ['/today?date=2026-11-20', '/meals?start=2026-11-14&end=2026-11-20', '/meals?start=2026-11-15&end=2026-11-21',
        '/targets?date=2026-12-21', '/exercises', '/library/2020-01-01-notes']) phone.store.set(`raven.cache:${k}`, '[]');
      phone.store.set('raven.queue', '[]');
      await c.pruneCache();
      expect([...phone.store.keys()].sort()).toEqual(['raven.cache:/exercises', 'raven.cache:/library/2020-01-01-notes',
        'raven.cache:/meals?start=2026-11-15&end=2026-11-21', 'raven.cache:/targets?date=2026-12-21', 'raven.queue']);
    } finally {
      vi.useRealTimers();
    }
  });
});
