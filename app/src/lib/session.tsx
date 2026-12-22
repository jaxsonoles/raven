/** The server connection and the profile, available everywhere. */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { api, clearCache, flushQueue, pruneCache, setConnection } from '@/api/client';
import type { Profile } from '@/api/types';
import { today } from './dates';
import { forgetGym } from './gym-arrival';
import { syncReminders } from './reminders-sync';
import { load, loadConnection, save, saveConnection, type Connection } from './storage';

type Session = {
  ready: boolean;
  connected: boolean;
  profile: Profile | null;
  connect: (c: Connection) => Promise<void>;
  disconnect: () => Promise<void>;
  saveProfile: (p: Profile) => Promise<void>;
  /** Read the profile again, after the coach changed it. */
  refreshProfile: () => Promise<void>;
};
const Ctx = createContext<Session | null>(null);
const PROFILE = 'raven.profile';

/**
 * Arriving at the gym can start the app while the phone is locked, and the Keychain can't be read then.
 * Wait for the app to be opened and try again, or it would stay blank.
 */
async function connectionOnceUnlocked(): Promise<Connection | null> {
  for (;;) {
    try {
      return await loadConnection();
    } catch {
      if (AppState.currentState === 'active') return null;
      await new Promise<void>((resolve) => {
        const sub = AppState.addEventListener('change', (s) => { if (s === 'active') { sub.remove(); resolve(); } });
      });
    }
  }
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [connected, setConnected] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);

  const refresh = useCallback(async () => {
    const p = await api.get<Profile>('/profile');
    setProfile(p);
    await save(PROFILE, p);
  }, []);

  useEffect(() => {
    void (async () => {
      const c = await connectionOnceUnlocked();
      if (c) {
        setConnection(c);
        setProfile(await load<Profile>(PROFILE));
        setConnected(true);
        await refresh().catch(() => {}); // offline start: the saved profile is enough
        void flushQueue();
      }
      setReady(true);
      void pruneCache();
    })();
  }, [refresh]);

  const connect = useCallback(async (c: Connection) => {
    setConnection(c);
    try {
      await refresh(); // proves the address and token work before anything is saved
    } catch (e) {
      setConnection(await loadConnection());
      throw e;
    }
    await saveConnection(c);
    setConnected(true);
  }, [refresh]);

  const disconnect = useCallback(async () => {
    await saveConnection(null);
    await save(PROFILE, null);
    await clearCache();
    setConnection(null);
    setConnected(false);
    setProfile(null);
    await forgetGym();
    await syncReminders(); // with no connection this only takes ours off the phone
  }, []);

  const saveProfile = useCallback(async (p: Profile) => {
    const saved = await api.put<Profile>('/profile', p, { date: today() });
    setProfile(saved);
    await save(PROFILE, saved);
  }, []);

  const refreshProfile = useCallback(() => refresh().catch(() => {}), [refresh]);
  const value = useMemo(() => ({ ready, connected, profile, connect, disconnect, saveProfile, refreshProfile }),
    [ready, connected, profile, connect, disconnect, saveProfile, refreshProfile]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): Session {
  const s = useContext(Ctx);
  if (!s) throw new Error('useSession outside SessionProvider');
  return s;
}
export const useUnits = () => useSession().profile?.units ?? 'us';
