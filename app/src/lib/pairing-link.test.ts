import { beforeEach, describe, expect, it, vi } from 'vitest';

// The Connect screen on a fake phone, opened by a link. Hooks run once and effects at once.
const phone = vi.hoisted(() => ({
  link: '',
  connection: null as null | { url: string; token: string },
  yes: false,
  asked: [] as string[],
  connected: [] as { url: string; token: string }[],
}));
vi.mock('react', () => ({
  useState: (v: unknown) => [v, () => {}],
  useRef: (v: unknown) => ({ current: v }),
  useEffect: (f: () => void) => { f(); },
}));
vi.mock('react/jsx-dev-runtime', () => ({ jsxDEV: () => null }));
vi.mock('react/jsx-runtime', () => ({ jsx: () => null, jsxs: () => null }));
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('expo-linking', () => ({ useLinkingURL: () => phone.link }));
vi.mock('expo-router', () => ({ useRouter: () => ({ replace: () => {} }) }));
vi.mock('@/api/client', () => ({ getConnection: () => phone.connection }));
vi.mock('@/lib/session', () => ({ useSession: () => ({ connected: !!phone.connection, connect: async (c: { url: string; token: string }) => { phone.connected.push(c); } }) }));
vi.mock('@/ui/kit', () => ({
  Button: '', Card: '', Field: '', Notice: '', Screen: '', Text: '',
  confirm: async (_title: string, message: string) => { phone.asked.push(message); return phone.yes; },
}));

const HOME = 'https://homeserver.tail.ts.net:8445';
async function open(url: string) {
  phone.link = `raven://connect?${new URLSearchParams({ url, token: 'new' })}`;
  (await import('@/app/connect')).default();
  await new Promise((r) => setTimeout(r, 5));
}
beforeEach(() => { Object.assign(phone, { connection: null, yes: false, asked: [], connected: [] }); });

describe('a pairing link', () => {
  it('connects a phone that has no server yet', async () => {
    await open(HOME);
    expect(phone.connected).toEqual([{ url: HOME, token: 'new' }]);
    expect(phone.asked).toEqual([]);
  });

  it('brings a new token for the same server without asking', async () => {
    phone.connection = { url: HOME, token: 'old' };
    await open(`${HOME}/`);
    expect(phone.connected).toEqual([{ url: HOME, token: 'new' }]);
    expect(phone.asked).toEqual([]);
  });

  it("can't move a connected phone to another server unless the user says yes", async () => {
    phone.connection = { url: HOME, token: 'old' };
    await open('https://evil.example');
    expect(phone.connected).toEqual([]);
    expect(phone.asked).toHaveLength(1);
    expect(phone.asked[0]).toContain('https://evil.example');
    phone.yes = true;
    await open('https://evil.example');
    expect(phone.connected).toEqual([{ url: 'https://evil.example', token: 'new' }]);
  });
});
