import { beforeEach, describe, expect, it, vi } from 'vitest';

// SessionProvider on a fake phone: hooks run once, effects at once, and the server answers when a test says so.
const phone = vi.hoisted(() => ({
  states: [] as { v: unknown }[],
  saved: null as unknown,
  connection: null as unknown,
  answer: null as null | ((p: unknown) => void),
  flushed: 0,
}));
vi.mock('react', () => ({
  createContext: () => ({ Provider: 'Provider' }),
  useContext: () => null,
  useState: (init: unknown) => {
    const box = { v: init };
    phone.states.push(box);
    return [box.v, (u: unknown) => { box.v = u; }];
  },
  useRef: (v: unknown) => ({ current: v }),
  useCallback: (f: unknown) => f,
  useMemo: (f: () => unknown) => f(),
  useEffect: (f: () => void) => { f(); },
}));
vi.mock('react/jsx-dev-runtime', () => ({ jsxDEV: (_t: unknown, props: unknown) => props }));
vi.mock('react/jsx-runtime', () => ({ jsx: (_t: unknown, props: unknown) => props }));
vi.mock('react-native', () => ({ AppState: { currentState: 'active', addEventListener: () => ({ remove() {} }) } }));
vi.mock('@/api/client', () => ({
  api: { get: () => new Promise((r) => { phone.answer = r; }), put: async (_p: string, body: unknown) => body },
  clearCache: async () => {},
  flushQueue: async () => { phone.flushed++; },
  pruneCache: async () => {},
  getConnection: () => phone.connection,
  setConnection: (c: unknown) => { phone.connection = c; },
}));
vi.mock('./gym-arrival', () => ({ forgetGym: async () => {} }));
vi.mock('./reminders-sync', () => ({ syncReminders: async () => {} }));
vi.mock('./storage', () => ({
  load: async () => phone.saved,
  save: async (_k: string, v: unknown) => { phone.saved = v; },
  loadConnection: async () => ({ url: 'https://homeserver.tail.ts.net', token: 't' }),
  saveConnection: async () => {},
}));

const tick = () => new Promise((r) => setTimeout(r, 5));
const ready = () => phone.states[0]!.v;
const profile = () => phone.states[2]!.v;

/** Starts the app and gives back what screens see through useSession. */
async function launch() {
  const { SessionProvider } = await import('./session');
  const { value } = SessionProvider({ children: null }) as unknown as { value: { disconnect: () => Promise<void> } };
  await tick();
  return value;
}

beforeEach(() => {
  vi.resetModules();
  Object.assign(phone, { states: [], saved: null, connection: null, answer: null, flushed: 0 });
});

describe('launch', () => {
  it("opens with the saved profile and doesn't wait for the server", async () => {
    phone.saved = { name: 'old' };
    await launch();
    expect(ready()).toBe(true);
    expect(profile()).toEqual({ name: 'old' });
    expect(phone.flushed).toBe(0);
    phone.answer!({ name: 'new' });
    await tick();
    expect(profile()).toEqual({ name: 'new' });
    expect(phone.saved).toEqual({ name: 'new' });
    expect(phone.flushed).toBe(1);
  });

  it('waits for the server when there is no saved profile', async () => {
    await launch();
    expect(ready()).toBe(false);
    phone.answer!({ name: 'new' });
    await tick();
    expect(ready()).toBe(true);
    expect(profile()).toEqual({ name: 'new' });
  });

  it("doesn't bring the profile back after a disconnect", async () => {
    phone.saved = { name: 'old' };
    const session = await launch();
    await session.disconnect();
    phone.answer!({ name: 'new' });
    await tick();
    expect(phone.saved).toBeNull();
  });
});
