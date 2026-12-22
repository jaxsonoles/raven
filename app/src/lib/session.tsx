/** The server connection and the profile, available everywhere. */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { api, clearCache, flushQueue, getConnection, pruneCache, setConnection } from '@/api/client';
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
  const saves = useRef(0);

  const refresh = useCallback(async () => {
    const c = getConnection();
    const n = saves.current;
    const p = await api.get<Profile>('/profile');
    if (getConnection() !== c || saves.current !== n) return; // disconnected or saved meanwhile: this answer is older
    setProfile(p);
    await save(PROFILE, p);
  }, []);

  useEffect(() => {
    void (async () => {
      const c = await connectionOnceUnlocked();
      if (c) {
        setConnection(c);
        const saved = await load<Profile>(PROFILE);
        setProfile(saved);
        setConnected(true);
        // A slow or unreachable server mustn't hold up the first screen when there's a saved profile to show.
        const fresh = refresh().catch(() => {}).then(() => void flushQueue());
        if (!saved) await fresh;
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
    setConnection(null); // first, so a read still under way doesn't save the profile again
    await saveConnection(null);
    await save(PROFILE, null);
    await clearCache();
    setConnected(false);
    setProfile(null);
    await forgetGym();
    await syncReminders(); // with no connection this only takes ours off the phone
  }, []);

  const saveProfile = useCallback(async (p: Profile) => {
    saves.current++;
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
