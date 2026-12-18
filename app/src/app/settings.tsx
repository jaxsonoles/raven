import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Platform, Share } from 'react-native';

import { api, clearRefused, getConnection, loadRefused, usePending, useQuery, type Refused } from '@/api/client';
import type { Memory, Reminders, Status, Targets, TargetsOut } from '@/api/types';
import { today } from '@/lib/dates';
import { useGym } from '@/lib/gym-arrival';
import { draftFromProfile, toProfile, type ProfileDraft } from '@/lib/profile-draft';
import { useSession } from '@/lib/session';
import { parseNumber } from '@/lib/units';
import { attempt, Button, Card, confirm, Divided, Field, ListRow, Loaded, Notice, Row, Screen, Text } from '@/ui/kit';
import { ProfileForm } from '@/ui/profile-form';

type MacroKey = 'kcal' | 'protein_g' | 'carbs_g' | 'fat_g' | 'fiber_g';
const MACROS: { key: MacroKey; label: string; unit: string; min: number; max: number }[] = [
  { key: 'kcal', label: 'Calories', unit: 'kcal', min: 800, max: 8000 },
  { key: 'protein_g', label: 'Protein', unit: 'g', min: 0, max: 500 },
  { key: 'carbs_g', label: 'Carbs', unit: 'g', min: 0, max: 1200 },
  { key: 'fat_g', label: 'Fat', unit: 'g', min: 0, max: 400 },
  { key: 'fiber_g', label: 'Fiber', unit: 'g', min: 0, max: 100 },
];
/** A refused change in words, from its path. */
function whatChanged(r: Refused): string {
  const [kind = '', id = ''] = r.path.split('/').filter(Boolean);
  const verb = r.method === 'DELETE' ? 'Deleting' : 'Saving';
  const body = (r.body ?? {}) as { title?: string; name?: string; date?: string };
  const named = body.title ?? body.name;
  const things: Record<string, string> = { meals: 'a meal', workouts: 'a workout', weights: `the weight for ${id}`, metrics: 'sleep or water', stack: 'a supplement', exercises: 'a custom exercise', shopping: 'a shopping list item', days: `the day ${id}` };
  return `${verb} ${things[kind] ?? kind}${named ? `: ${named}` : ''}${body.date && kind !== 'weights' ? ` (${body.date})` : ''}`;
}

const SOURCE: Record<Targets['source'], string> = { formula: 'From your profile', adaptive: 'Learned from your logs', manual: 'Set by you' };

export default function Settings() {
  return (
    <Screen>
      <RemindersRow />
      <ProfileSection />
      <TargetsSection />
      <MemorySection />
      <ConnectionSection />
    </Screen>
  );
}

function RemindersRow() {
  const router = useRouter();
  const query = useQuery<Reminders>('/reminders');
  const { gym } = useGym();
  const r = query.data;
  const on = r?.enabled ? [r.log_food, r.behind, r.weigh_in, r.workout, gym?.on].filter(Boolean).length : 0;
  const detail = !r ? '' : on ? `${on} on` : 'Off';
  return <Card><ListRow title="Reminders" detail={detail} onPress={() => router.push('/reminders')} /></Card>;
}

function ProfileSection() {
  const { profile, saveProfile } = useSession();
  const [edited, setDraft] = useState<ProfileDraft | null>(null);
  const draft = edited ?? (profile ? draftFromProfile(profile) : null);
  const [problem, setProblem] = useState('');
  const [saved, setSaved] = useState(false);
  if (!draft) return <Notice>Your profile hasn't loaded. Check your connection and try again.</Notice>;

  const save = async () => {
    const { profile: p, problems } = toProfile(draft, today());
    if (!p) { setProblem(problems[0]!.message); return; }
    const done = await attempt(() => saveProfile({ ...p, onboarded: true }).then(() => true));
    if (done) setSaved(true);
  };
  return (
    <>
      <Text size="title">Your profile</Text>
      <ProfileForm draft={draft} onChange={(d) => { setDraft(d); setProblem(''); setSaved(false); }} />
      {problem ? <Notice tone="warn">{problem}</Notice> : null}
      {saved ? <Notice tone="good">Saved.</Notice> : null}
      <Button title="Save profile" onPress={save} />
    </>
  );
}

function TargetsSection() {
  const day = today();
  const query = useQuery<TargetsOut>('/targets', { date: day });
  const [edit, setEdit] = useState<Record<MacroKey, string> | null>(null);
  const [problem, setProblem] = useState('');

  const recalc = () => attempt(() => api.post<TargetsOut>('/targets/recalculate', undefined, { date: day }));
  const startEdit = (t: Targets) => { setProblem(''); setEdit(Object.fromEntries(MACROS.map((m) => [m.key, String(t[m.key])])) as Record<MacroKey, string>); };
  const saveEdit = async (t: Targets | null) => {
    if (!edit) return;
    const values = {} as Record<MacroKey, number>;
    for (const m of MACROS) {
      const n = parseNumber(edit[m.key]);
      if (n === null || n < m.min || n > m.max) { setProblem(`${m.label} should be a number from ${m.min} to ${m.max}.`); return; }
      values[m.key] = Math.round(n);
    }
    const done = await attempt(() => api.put<TargetsOut>('/targets', { ...values, tdee: t?.tdee ?? 0 }, { date: day }));
    if (done) setEdit(null);
  };

  return (
    <>
      <Text size="title">Daily targets</Text>
      <Loaded query={query}>
        {({ targets: t, learning }) => (
          <Card>
            {edit ? (
              <>
                {MACROS.map((m) => (
                  <Field key={m.key} label={`${m.label} (${m.unit})`} value={edit[m.key]} keyboardType="number-pad"
                    onChangeText={(v) => { setEdit({ ...edit, [m.key]: v }); setProblem(''); }} />
                ))}
                {problem ? <Notice tone="warn">{problem}</Notice> : null}
                <Text size="small" tone="dim">Stays until you recalculate.</Text>
                <Row>
                  <Button kind="secondary" title="Cancel" onPress={() => setEdit(null)} />
                  <Button title="Save targets" onPress={() => saveEdit(t)} />
                </Row>
              </>
            ) : t ? (
              <>
                <Divided>
                  {MACROS.map((m) => <ListRow key={m.key} title={m.label} right={`${t[m.key]} ${m.unit}`} />)}
                </Divided>
                <Text size="small" tone="dim">{SOURCE[t.source]}{t.tdee ? ` · burn about ${t.tdee.toLocaleString('en-US')} kcal a day` : ''}</Text>
                {t.notes.map((n, i) => <Text key={i} size="small" tone="dim">{n}</Text>)}
                {learning ? <Text size="small" tone="dim">{learning}</Text> : null}
                <Row wrap>
                  <Button kind="secondary" title="Edit" onPress={() => startEdit(t)} />
                  <Button kind="secondary" title="Recalculate" onPress={recalc} />
                </Row>
              </>
            ) : (
              <>
                <Text tone="dim">{learning || 'Log your weight to get targets.'}</Text>
                <Button kind="secondary" title="Recalculate" onPress={recalc} />
              </>
            )}
          </Card>
        )}
      </Loaded>
    </>
  );
}

function MemorySection() {
  const query = useQuery<Memory[]>('/memories');
  const forget = async (m: Memory) => {
    if (!(await confirm('Forget this?', `The coach will no longer know: “${m.text}”`, 'Forget'))) return;
    await attempt(() => api.del(`/memories/${m.id}`));
  };
  return (
    <>
      <Text size="title">What the coach remembers</Text>
      <Loaded query={query}>
        {(items) => (
          <Card>
            {items.length ? (
              <Divided>
                {items.map((m) => (
                  <ListRow key={m.id} title={m.text}
                    right={<Button kind="plain" title="Forget" label={`Forget: ${m.text}`} onPress={() => forget(m)} />} />
                ))}
              </Divided>
            ) : <Text tone="dim">Nothing yet. Lasting things you tell the coach show up here.</Text>}
          </Card>
        )}
      </Loaded>
    </>
  );
}

function ConnectionSection() {
  const router = useRouter();
  const { disconnect } = useSession();
  const pending = usePending();
  const status = useQuery<Status>('/status');
  const [refused, setRefused] = useState<Refused[]>([]);
  useFocusEffect(useCallback(() => { void loadRefused().then(setRefused); }, [pending]));

  const leave = async () => {
    const unsent = pending > 0 ? ` ${pending === 1 ? '1 change hasn\'t' : `${pending} changes haven't`} reached the server yet and will be lost.` : '';
    if (!(await confirm('Disconnect from this server?', `Raven forgets the address and token on this device. Your data stays on the server.${unsent}`, 'Disconnect'))) return;
    await attempt(async () => {
      await disconnect();
      router.replace('/connect');
    });
  };

  const exportData = () => attempt(async () => {
    const data = await api.get<unknown>('/export');
    const json = JSON.stringify(data, null, 2);
    const name = `raven-export-${today()}.json`;
    if (Platform.OS === 'web') {
      const href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = href;
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(href), 1000);
    } else {
      await Share.share({ title: name, message: json });
    }
  });

  return (
    <>
      <Text size="title">Server</Text>
      <Card>
        <ListRow title="Address" detail={getConnection()?.url ?? 'Not connected'} />
        <Loaded query={status}>
          {(s) => (
            <Divided>
              <ListRow title="AI" right={`${s.brain} · ${s.model}`} />
              <ListRow title="Library" right={`${s.docs} articles · ${s.foods} foods`} />
              <ListRow title="Catalog" right={`${s.exercises} exercises · ${s.supplements} supplements`} />
            </Divided>
          )}
        </Loaded>
        {pending > 0 ? <Notice>{pending === 1 ? '1 change' : `${pending} changes`} waiting to send.</Notice> : null}
        {refused.length ? (
          <Card style={{ padding: 0 }}>
            <Notice tone="warn">
              The server turned down {refused.length === 1 ? 'a change' : `${refused.length} changes`} made while offline, so {refused.length === 1 ? 'it isn\'t' : 'they aren\'t'} saved. Enter {refused.length === 1 ? 'it' : 'them'} again if you still need {refused.length === 1 ? 'it' : 'them'}.
            </Notice>
            <Divided>
              {refused.map((r, i) => <ListRow key={i} title={whatChanged(r)} detail={r.error} />)}
            </Divided>
            <Button kind="secondary" title="Dismiss" label="Dismiss the list of refused changes" onPress={async () => { await clearRefused(); setRefused([]); }} />
          </Card>
        ) : null}
        <Button kind="secondary" title="Export my data" onPress={exportData} />
        <Button kind="danger" title="Disconnect" onPress={leave} />
      </Card>
    </>
  );
}
