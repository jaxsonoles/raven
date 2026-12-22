import { beforeEach, describe, expect, it, vi } from 'vitest';

// The client runs against a fake phone: storage in a Map, React hooks that run once, and a fetch each test sets.
const phone = vi.hoisted(() => ({ store: new Map<string, string>(), writes: [] as string[], states: [] as { v: unknown }[] }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: {
  getItem: async (k: string) => phone.store.get(k) ?? null,
  setItem: async (k: string, v: string) => { phone.store.set(k, v); phone.writes.push(k); },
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
  phone.writes.length = 0;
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

describe('queued changes over a cached copy', () => {
  const shown = () => (phone.states.at(-1)!.v as { data: unknown }).data;

  it('shows what is waiting to be sent over a read of the same path', async () => {
    let online = true;
    let server: Record<string, unknown> = { meals: true, water: false, time: '08:00' };
    serve((m, _p, body) => {
      if (!online) throw new TypeError('Network request failed');
      if (m === 'PUT') server = { ...server, ...(body as object) };
      return json(server);
    });
    const q = c.useQuery('/reminders');
    await tick();
    online = false;
    await c.api.offline('PUT', '/reminders', { water: true });
    await c.api.offline('PUT', '/reminders', { time: '09:00' });
    await tick();
    expect(shown()).toEqual({ meals: true, water: true, time: '09:00' });
    expect(JSON.parse(phone.store.get('raven.cache:/reminders')!)).toEqual({ meals: true, water: false, time: '08:00' }); // the server's copy
    online = true;
    await c.flushQueue();
    await tick();
    expect(server).toEqual({ meals: true, water: true, time: '09:00' });
    expect(shown()).toEqual(server);
    q.setData({ meals: false, water: true, time: '09:00' }, c.startRead());
    expect(shown()).toEqual({ meals: false, water: true, time: '09:00' });
  });

  it('leaves lists and other paths alone', async () => {
    let online = true;
    serve(() => { if (!online) throw new TypeError('Network request failed'); return json([{ metric: 'sleep_h', value: 7 }]); });
    c.useQuery('/metrics', { start: '2026-12-22', end: '2026-12-22' });
    await tick();
    online = false;
    await c.api.offline('PUT', '/metrics', [{ metric: 'water_ml', value: 250 }]);
    await tick();
    expect(shown()).toEqual([{ metric: 'sleep_h', value: 7 }]);
  });
});

describe('refetching', () => {
  const gets = () => seen.filter((s) => s.startsWith('GET'));

  it('reads each visible screen once after a write', async () => {
    serve((m) => json(m === 'GET' ? [] : { saved: 1 }));
    c.useQuery('/today', { date: '2026-12-22', hour: 9 }, ['date']);
    c.useQuery('/exercises');
    await tick();
    seen.length = 0;
    expect(await c.api.offline('PUT', '/metrics', [{ metric: 'water_ml', value: 250 }])).toBe(true);
    await tick();
    expect(gets().sort()).toEqual(['GET /exercises', 'GET /today?date=2026-12-22&hour=9']);
  });

  it('still reads again after a write that has to wait', async () => {
    let online = false;
    serve((m) => { if (!online) throw new TypeError('Network request failed'); return json(m === 'GET' ? [] : { ok: true }); });
    const planned: number[] = [];
    c.onWrite(() => { planned.push(1); });
    c.useQuery('/exercises');
    await tick();
    expect(await c.api.offline('PUT', '/meals/m1', {})).toBe(false);
    expect(planned).toHaveLength(1);
    await tick();
    online = true;
    seen.length = 0;
    await c.flushQueue();
    await tick();
    expect(planned).toHaveLength(2);
    expect(gets()).toEqual(['GET /exercises']);
  });

  it('shares one request between identical reads', async () => {
    serve(() => json([]));
    c.useQuery('/targets', { date: '2026-12-22' });
    c.useQuery('/targets', { date: '2026-12-22' });
    c.useQuery('/targets', { date: '2026-12-21' });
    await tick();
    expect(gets()).toEqual(['GET /targets?date=2026-12-22', 'GET /targets?date=2026-12-21']);
  });

  it("doesn't save an answer that hasn't changed", async () => {
    let body: unknown = [{ id: 'a' }];
    serve(() => json(body));
    const q = c.useQuery('/exercises');
    await tick();
    await q.reload();
    await q.reload();
    expect(phone.writes).toEqual(['raven.cache:/exercises']);
    body = [{ id: 'b' }];
    await q.reload();
    expect(phone.writes).toEqual(['raven.cache:/exercises', 'raven.cache:/exercises']);
    expect(JSON.parse(phone.store.get('raven.cache:/exercises')!)).toEqual([{ id: 'b' }]);
  });

  it("doesn't save again what was already on the phone", async () => {
    phone.store.set('raven.cache:/exercises', JSON.stringify([{ id: 'a' }]));
    serve(() => json([{ id: 'a' }]));
    c.useQuery('/exercises');
    await tick();
    expect(seen).toEqual(['GET /exercises']);
    expect(phone.writes).toEqual([]);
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
