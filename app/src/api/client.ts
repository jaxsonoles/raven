/**
 * Talks to the Raven server.
 *
 * Reads are cached on the device, so every screen still opens with no signal.
 * Writes marked `offline` go through an ordered queue: if the server can't be
 * reached they wait and are retried. Those endpoints are all PUT or DELETE with
 * an id made on the phone, so sending one twice is harmless.
 */
import { File } from 'expo-file-system';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { addDays, today } from '@/lib/dates';
import { keys, load, remove, save, type Connection } from '@/lib/storage';

export class ApiError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}
export class OfflineError extends Error {}

let connection: Connection | null = null;
export const setConnection = (c: Connection | null) => { connection = c; };
export const getConnection = () => connection;

export type PickedPhoto = { uri: string; name: string; type: string; file?: Blob };
type Params = Record<string, string | number | boolean | undefined>;

function query(params?: Params): string {
  const q = Object.entries(params ?? {}).filter(([, v]) => v !== undefined).map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&');
  return q ? `?${q}` : '';
}
const url = (path: string, params?: Params) => `${connection?.url.replace(/\/+$/, '') ?? ''}/api${path}${query(params)}`;
export const authHeader = () => ({ Authorization: `Bearer ${connection?.token ?? ''}` });
export const photoSource = (name: string) => ({ uri: url(`/photos/${name}`), headers: authHeader() });

async function request<T>(method: string, path: string, opts: { params?: Params; body?: unknown; form?: FormData; timeoutMs?: number } = {}): Promise<T> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), opts.timeoutMs ?? 15000);
  let res: Response;
  try {
    res = await fetch(url(path, opts.params), {
      method,
      headers: { ...authHeader(), ...(opts.body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: opts.form ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
      signal: ctl.signal,
    });
  } catch {
    throw new OfflineError(ctl.signal.aborted
      ? 'The request timed out. Check your connection and try again.'
      : "Can't reach your Raven server. Check that Tailscale is on.");
  } finally {
    clearTimeout(timer);
  }
  if (res.ok) return (await res.json()) as T;
  let detail = `The server returned an error (${res.status}).`;
  try {
    const body = (await res.json()) as { detail?: unknown };
    if (typeof body.detail === 'string') detail = body.detail;
    else if (Array.isArray(body.detail)) detail = `Check ${(body.detail[0] as { loc?: unknown[] })?.loc?.slice(1).join(' ') || 'what you entered'}.`;
  } catch { /* not JSON, e.g. a proxy error page */ }
  throw new ApiError(detail, res.status);
}

// --- offline write queue -----------------------------------------------------------------
export type Job = { method: 'PUT' | 'DELETE'; path: string; params?: Params; body?: unknown;
  /** Server faults so far. Kept with the job, so a change the server always fails on can't hold up the rest for ever. */
  tries?: number };
/** A queued change the server turned down. Kept on the phone so it isn't silently gone. */
export type Refused = Job & { error: string; at: string };
const PATIENT_MS = 320_000;
const QUEUE = 'raven.queue';
const REFUSED = 'raven.refused';
const TRIES = 5;
/** A proxy with nothing behind it, or a server starting up, says nothing about the change itself. */
const faulted = (status: number) => status >= 500 && status !== 502 && status !== 503 && status !== 504;
/** Bumped by clearCache, so work that started before a disconnect doesn't write what it knew back to the phone. */
let generation = 0;
let queue: Job[] | null = null;
let opening: Promise<Job[]> | null = null;
/** api.offline calls still waiting on their own job: a refusal goes straight back to the screen that asked. */
const waiting = new Map<Job, (message: string) => void>();
let flushing: Promise<void> | null = null;
const watchers = new Set<() => void>();
/** Told when a queued change reached the server (no message), or was turned down after the screen that made it had moved on. */
const doneWatchers = new Set<(job: Job, refused?: string) => void>();
export function onJobDone(w: (job: Job, refused?: string) => void): () => void {
  doneWatchers.add(w);
  return () => { doneWatchers.delete(w); };
}
const changed = () => watchers.forEach((w) => w());
/** A screen's own fault must not look like a failed request: the change reached the server and mustn't be sent again. */
const told = (job: Job, refused?: string) => doneWatchers.forEach((w) => { try { w(job, refused); } catch { /* the screen's to fix */ } });

async function jobs(): Promise<Job[]> {
  // Two calls at launch must share one list, or the second would replace the first's.
  opening ??= load<Job[]>(QUEUE).then((q) => (queue ??= q ?? []));
  return queue ?? opening;
}

export function flushQueue(): Promise<void> {
  flushing ??= (async () => {
    const gen = generation;
    const q = await jobs();
    let sent = false;
    while (q.length && connection) {
      const job = q[0]!;
      try {
        await request(job.method, job.path, { params: job.params, body: job.body });
        if (gen !== generation) return;
        told(job);
      } catch (e) {
        if (gen !== generation) return;
        // A wrong token can be fixed, so keep waiting. So can a server fault, but everything after it waits too, so not for ever.
        // Any other 4xx will never succeed.
        if (!(e instanceof ApiError) || e.status === 401) break;
        if (e.status >= 500) {
          if (!faulted(e.status)) break;
          job.tries = (job.tries ?? 0) + 1;
          if (job.tries < TRIES) {
            await save(QUEUE, q);
            break;
          }
        }
        const answer = waiting.get(job);
        if (answer) answer(e.message);
        else {
          const refused = (await load<Refused[]>(REFUSED)) ?? [];
          if (gen !== generation) return;
          await save(REFUSED, [...refused, { ...job, error: e.message, at: new Date().toISOString() }].slice(-50));
          told(job, e.message);
        }
      }
      if (gen !== generation) return;
      q.shift();
      sent = true;
      await save(QUEUE, q);
    }
    if (sent) bump(null);
  })().finally(() => { flushing = null; changed(); });
  return flushing;
}

const plain = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
/**
 * A read of exactly what queued PUTs write shows them over the server's copy until they're sent, so an edit made from it
 * starts from the last one, not from what the server had. Each body's fields go over in order. Lists are left alone.
 */
function withQueued<T>(path: string, data: T): T {
  let out: unknown = data;
  for (const j of queue ?? []) if (j.method === 'PUT' && j.path === path && plain(out) && plain(j.body)) out = { ...out, ...j.body };
  return out as T;
}

/** Changes still waiting to reach the server, oldest first, so a screen can show them over a cached copy. */
export const queuedJobs = async (): Promise<readonly Job[]> => [...(await jobs())];

/** Sends what's waiting under a path first, for a request that must not overtake it. Throws if some of it can't be sent yet. */
export async function sendFirst(prefix: string): Promise<void> {
  await flushQueue();
  if ((await jobs()).some((j) => j.path.startsWith(prefix))) throw new OfflineError("Your earlier changes haven't reached the server yet. Try again when you have signal.");
}

/** How many changes are still waiting to reach the server. */
export function usePending(): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    const read = () => void jobs().then((q) => setN(q.length));
    read();
    watchers.add(read);
    const timer = setInterval(() => void flushQueue(), 30000);
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') void flushQueue(); });
    return () => { watchers.delete(read); clearInterval(timer); sub.remove(); };
  }, []);
  return n;
}

async function photoPart(p: PickedPhoto): Promise<Blob> {
  if (p.file) return p.file;
  if (Platform.OS === 'web') return (await fetch(p.uri)).blob();
  // Expo 58's global fetch (`expo/fetch`) rejects React Native's `{ uri, name, type }` FormData parts;
  // it accepts a Blob or an object with `{ name, type, bytes() }`.
  let bytes: Uint8Array;
  try {
    bytes = await new File(p.uri).bytes();
  } catch {
    throw new Error("Couldn't read that photo. Try picking it again.");
  }
  return { name: p.name || 'photo.jpg', type: p.type || 'image/jpeg', bytes: () => bytes } as unknown as Blob;
}

// --- calls ------------------------------------------------------------------------------------
export const api = {
  get: <T>(path: string, params?: Params) => request<T>('GET', path, { params }),
  put: <T>(path: string, body?: unknown, params?: Params) => request<T>('PUT', path, { body: body ?? {}, params }).then(bump),
  post: <T>(path: string, body?: unknown, params?: Params) => request<T>('POST', path, { body: body ?? {}, params }).then(bump),
  del: <T>(path: string, params?: Params) => request<T>('DELETE', path, { params }).then(bump),
  /** AI calls: photos and text in, up to a few minutes. */
  form: async <T>(path: string, fields: Record<string, string>, photos: PickedPhoto[] = []) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.append(k, v);
    for (const p of photos) form.append('photos', await photoPart(p), p.name);
    return request<T>('POST', path, { form, timeoutMs: 200000 }).then(bump);
  },
  slowPost: <T>(path: string, body?: unknown, params?: Params) => request<T>('POST', path, { body: body ?? {}, params, timeoutMs: 200000 }).then(bump),
  /**
   * For work that takes minutes and that the server does once per id in the body. Locking the phone or losing signal cuts the
   * request but not the work, so ask again with the same body and get its result.
   */
  patientPost: async <T>(path: string, body: unknown, params?: Params): Promise<T> => {
    let slept = 0;
    for (let tries = 1; ; tries++) {
      const started = Date.now();
      try {
        return await request<T>('POST', path, { body, params, timeoutMs: PATIENT_MS }).then(bump);
      } catch (e) {
        // Refused at once: there's no connection. A long wait is a timeout or a phone that slept through the answer; the clock
        // can't tell which, and the server has the result of the second, so that gets one more try.
        const took = Date.now() - started;
        if (!(e instanceof OfflineError) || took < 5000 || tries >= 4 || (took >= PATIENT_MS && ++slept > 1)) throw e;
        await new Promise((r) => setTimeout(r, 2000));
      }
    }
  },
  /**
   * Saves now if there's signal, later if there isn't. Resolves true if it reached the server.
   * Throws if the server refused it right away, so the screen can keep what the user entered.
   */
  offline: async (method: 'PUT' | 'DELETE', path: string, body?: unknown, params?: Params): Promise<boolean> => {
    const q = await jobs();
    const job: Job = { method, path, body, params };
    const out = { refused: null as string | null };
    waiting.set(job, (message) => { out.refused = message; });
    q.push(job);
    await save(QUEUE, q);
    changed();
    const before = bumps;
    try {
      // With no signal a request takes a while to give up. Don't make the user wait for that mid-workout.
      await Promise.race([flushQueue(), new Promise((r) => setTimeout(r, 2500))]);
    } finally {
      waiting.delete(job);
    }
    if (bumps === before) bump(null); // the flush already did, if it sent anything
    if (out.refused !== null) throw new ApiError(out.refused, 422);
    return !(queue ?? []).includes(job);
  },
};

// --- cached reads ---------------------------------------------------------------------------------
const CACHE = 'raven.cache:';
/** Searches stay in memory: a saved copy per thing typed would pile up on the phone. */
const kept = (params?: Params) => params?.q === undefined;
const memory = new Map<string, unknown>();
/** What's saved under each key, as JSON, so an answer that hasn't changed isn't written again. */
const stored = new Map<string, string>();
/** Reads can finish out of order. The one that started last wins, or an older answer would undo what's on screen. */
let reads = 0;
/** A number for a request about to start, later than every one before it. */
export const startRead = () => ++reads;
const newest = new Map<string, number>();
const readers = new Set<() => void>();
const writers = new Set<() => void>();
/** Identical reads under way share one request. */
const inflight = new Map<string, { n: number; answer: Promise<unknown> }>();
let bumps = 0;
function shared<T>(path: string, params?: Params): { n: number; answer: Promise<T> } {
  const at = url(path, params);
  let r = inflight.get(at);
  if (!r) {
    const mine = { n: startRead(), answer: request<unknown>('GET', path, { params }) };
    inflight.set(at, mine);
    void mine.answer.catch(() => {}).finally(() => { if (inflight.get(at) === mine) inflight.delete(at); });
    r = mine;
  }
  return r as { n: number; answer: Promise<T> };
}
/** After any write, visible screens refetch. Reads already under way may not include it, so they aren't shared any more. */
function bump<T>(value: T): T {
  bumps++;
  inflight.clear();
  readers.forEach((r) => r());
  writers.forEach((w) => w());
  return value;
}
/** Called after every write, sent or queued. Reminders are planned again from it. */
export function onWrite(w: () => void): () => void {
  writers.add(w);
  return () => { writers.delete(w); };
}

export type Query<T> = { data: T | null; error: string | null; loading: boolean; stale: boolean; reload: () => Promise<void>;
  /** `startRead()` of the request the data came from; 0 for a copy saved on the phone. */
  read: number;
  /** Show a write's own answer, with the `startRead()` taken before it was sent. Ignored if something newer is showing. */
  setData: (data: T, read: number) => void };

/**
 * GET with a device cache. Refetches when the screen gains focus and after any write. Pass null to skip.
 * `cacheParams` names the params that pick the cached copy (default: all), for params like the hour that
 * shouldn't make a saved copy unreachable when there's no signal.
 */
export function useQuery<T>(path: string | null, params?: Params, cacheParams?: readonly string[]): Query<T> {
  const keyed = cacheParams && params ? Object.fromEntries(Object.entries(params).filter(([k]) => cacheParams.includes(k))) : params;
  const key = path === null ? null : `${CACHE}${path}${query(keyed)}`;
  const [state, setState] = useState<{ key: string | null; data: T | null; read: number; error: string | null; loading: boolean; stale: boolean }>(
    { key, data: key ? ((memory.get(key) as T) ?? null) : null, read: key ? (newest.get(key) ?? 0) : 0, error: null, loading: key !== null, stale: false });
  const full = path === null ? null : url(path, params); // a param left out of the key still refetches when it changes
  const live = useRef(key);
  live.current = key;
  const args = useRef({ path, params });
  args.current = { path, params };

  const reload = useCallback(async () => {
    const k = live.current;
    const { path: p, params: ps } = args.current;
    if (k === null || p === null) return;
    if (queue === null) await jobs();
    const put = (next: Partial<typeof state>) => { if (live.current === k) setState((s) => ({ ...(s.key === k ? s : { data: null, read: 0, error: null, loading: true, stale: false }), ...next, key: k } as typeof s)); };
    if (memory.has(k)) put({ data: withQueued(p, memory.get(k) as T), read: newest.get(k) ?? 0 });
    else if (kept(ps)) {
      const disk = await load<T>(k);
      if (disk !== null && !stored.has(k)) stored.set(k, JSON.stringify(disk));
      if (disk !== null && !memory.has(k)) put({ data: withQueued(p, disk), stale: true });
    }
    const gen = generation;
    try {
      const { n, answer } = shared<T>(p, ps);
      const data = await answer;
      if (gen !== generation) return; // disconnected meanwhile
      if (n > (newest.get(k) ?? 0)) {
        newest.set(k, n);
        const text = JSON.stringify(data);
        if (!memory.has(k) || stored.get(k) !== text) memory.set(k, data); // the same answer keeps the same object
        if (stored.get(k) !== text) {
          stored.set(k, text);
          if (kept(ps)) void save(k, data);
        }
      }
      put({ data: withQueued(p, memory.get(k) as T), read: newest.get(k) ?? 0, error: null, loading: false, stale: false });
    } catch (e) {
      put({ error: e instanceof Error ? e.message : 'Something went wrong.', loading: false, stale: true });
    }
  }, []);

  const setData = useCallback((data: T, read: number) => {
    const k = live.current;
    const p = args.current.path;
    if (k === null || p === null || read <= (newest.get(k) ?? 0)) return;
    newest.set(k, read);
    memory.set(k, data);
    const text = JSON.stringify(data);
    if (stored.get(k) !== text) {
      stored.set(k, text);
      if (kept(args.current.params)) void save(k, data);
    }
    setState({ key: k, data: withQueued(p, data), read, error: null, loading: false, stale: false });
  }, []);

  useFocusEffect(useCallback(() => {
    void reload();
    const r = () => void reload();
    readers.add(r);
    return () => { readers.delete(r); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, full, reload]));

  const current = state.key === key;
  return { data: current ? state.data : null, error: current ? state.error : null, loading: current ? state.loading : key !== null, stale: current && state.stale, read: current ? state.read : 0, reload, setData };
}

/** Queued changes the server refused after the screen that made them had closed. */
export const loadRefused = async () => (await load<Refused[]>(REFUSED)) ?? [];
export const clearRefused = () => save(REFUSED, null);

export async function clearCache(): Promise<void> {
  generation++;
  memory.clear();
  stored.clear();
  inflight.clear();
  newest.clear();
  queue = [];
  await save(QUEUE, null);
  await clearRefused();
  await remove(await keys(CACHE));
}

/** Copies of days more than a month back, which nothing opens any more. One is saved per day, so they'd pile up. */
export async function pruneCache(): Promise<void> {
  const cutoff = addDays(today(), -31);
  const old = (await keys(CACHE)).filter((k) => {
    const days = k.split('?')[1]?.match(/\d{4}-\d{2}-\d{2}/g);
    return !!days && days.every((d) => d < cutoff);
  });
  old.forEach((k) => stored.delete(k));
  if (old.length) await remove(old);
}
