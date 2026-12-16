import Ionicons from '@expo/vector-icons/Ionicons';
import { useRouter, type Href } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Switch, View } from 'react-native';

import { api, useQuery } from '@/api/client';
import type { StackIn, StackItem, Supplement, SupplementPlan } from '@/api/types';
import { niceDay, today } from '@/lib/dates';
import { showTime } from '@/lib/reminders';
import { askPermission } from '@/lib/reminders-sync';
import { useUnits } from '@/lib/session';
import { byTier, cautions, customId, filterSupplements, GOALS, monthlyCost, PRIORITY, shortDose, TIERS } from '@/lib/supplement-info';
import { humanize } from '@/lib/trends';
import { Button, Card, Choice, Divided, Field, ListRow, Loaded, Notice, Row, Screen, Spacer, Text, attempt } from '@/ui/kit';
import { addToStack, removeFromStack } from '@/ui/stack-actions';
import { space, useColors } from '@/ui/theme';
import { TimeField } from '@/ui/time-field';

const GOAL_OPTIONS = [{ value: '', label: 'All goals' }, ...GOALS] as const;

export default function Supplements() {
  const router = useRouter();
  const stack = useQuery<StackItem[]>('/stack', { date: today() });
  const catalog = useQuery<Supplement[]>('/supplements');
  const plan = useQuery<SupplementPlan | null>('/supplements/plan');
  const [building, setBuilding] = useState(false);
  const [search, setSearch] = useState('');
  const [goal, setGoal] = useState<string>('');
  const [planOpen, setPlanOpen] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  // Changes made here, shown until the server's copy catches up.
  const [local, setLocal] = useState<Record<string, StackIn>>({});
  useEffect(() => setLocal({}), [stack.data]);

  const byId = new Map((catalog.data ?? []).map((s) => [s.id, s]));
  const mine = new Set((stack.data ?? []).map((s) => s.supplement_id));
  const open = (id: string) => router.push(`/supplement/${encodeURIComponent(id)}` as Href);
  const nameOf = (id: string) => byId.get(id)?.name ?? humanize(id);
  const change = (id: string, patch: StackIn) => {
    setLocal((l) => ({ ...l, [id]: { ...l[id], ...patch } }));
    if (patch.remind_at) void askPermission();
    void attempt(() => api.offline('PUT', `/stack/${encodeURIComponent(id)}`, patch, { date: today() }));
  };

  const build = async () => {
    setBuilding(true);
    if (await attempt(() => api.slowPost<SupplementPlan>('/supplements/plan', {}, { date: today() }))) setPlanOpen(true);
    setBuilding(false);
  };

  return (
    <Screen onRefresh={() => Promise.all([stack.reload(), catalog.reload(), plan.reload()])}>
      <Card title="My stack">
        <Loaded query={stack}>
          {(items) => items.length ? (
            <Divided>
              {items.map((s) => (
                <StackRow key={s.supplement_id} s={{ ...s, ...local[s.supplement_id] } as StackItem} open={openId === s.supplement_id}
                  onToggle={() => setOpenId((o) => (o === s.supplement_id ? null : s.supplement_id))} onChange={(p) => change(s.supplement_id, p)}
                  onDetails={byId.has(s.supplement_id) ? () => open(s.supplement_id) : undefined} />
              ))}
            </Divided>
          ) : <Text tone="dim">Nothing yet.</Text>}
        </Loaded>
        <AddOwn taken={mine} />
        <Button title="Reminders" kind="plain" small onPress={() => router.push('/reminders')} />
      </Card>

      <Card title="My plan">
        <Loaded query={plan} empty={<Text tone="dim">What's worth taking, for your goals and health.</Text>}>
          {(p) => (
            <View style={{ gap: space.m }}>
              <Text size="small" tone="dim">Made {niceDay(p.date)}</Text>
              <Text lines={planOpen ? undefined : 2}>{p.summary}</Text>
              <Button title={planOpen ? 'Hide plan' : 'Show plan'} kind="secondary" small onPress={() => setPlanOpen(!planOpen)} />
              {!planOpen ? null : p.picks.map((pick) => {
                const s = byId.get(pick.supplement_id);
                const warn = s ? cautions(s).length : 0;
                return (
                  <Card key={pick.supplement_id} style={{ padding: 0 }}>
                    <Row><Text bold>{nameOf(pick.supplement_id)}</Text><Spacer /><Text size="small" tone="accent" bold>{PRIORITY[pick.priority]}</Text></Row>
                    <Text>{pick.why}</Text>
                    {s ? <Text size="small" tone="dim">{[s.dose, s.timing, monthlyCost(s.monthly_cost_usd)].filter(Boolean).join(' · ')}</Text> : null}
                    {warn ? <Text size="small" tone="warn">{warn} caution{warn > 1 ? 's' : ''}. Read before adding.</Text> : null}
                    <Row wrap>
                      {mine.has(pick.supplement_id) ? <Text size="small" tone="good">In your stack</Text>
                        : s ? <Button title="Add" kind="secondary" small onPress={() => addToStack(s)} label={`Add ${s.name} to my stack`} /> : null}
                      <Button title="Details" kind="plain" small onPress={() => open(pick.supplement_id)} label={`Details for ${nameOf(pick.supplement_id)}`} />
                    </Row>
                  </Card>
                );
              })}
              {planOpen && p.food_first.length ? (
                <View style={{ gap: space.xs }}>
                  <Text bold>Food first</Text>
                  {p.food_first.map((f, i) => <Text key={i}>• {f}</Text>)}
                </View>
              ) : null}
              {planOpen && p.skip.length ? (
                <View style={{ gap: space.xs }}>
                  <Text bold>You can skip</Text>
                  {p.skip.map((x) => <Text key={x.supplement_id}><Text bold>{nameOf(x.supplement_id)}:</Text> {x.why}</Text>)}
                </View>
              ) : null}
            </View>
          )}
        </Loaded>
        {building ? <Notice>Building your plan. Up to a minute.</Notice> : null}
        <Button title={plan.data ? 'Build a new plan' : 'Build my plan'} kind={plan.data ? 'plain' : 'primary'} onPress={build} busy={building} />
        <Text size="small" tone="dim">Not medical advice. Ask your doctor first if you take medicines or have a condition.</Text>
      </Card>

      <Text size="title">All supplements</Text>
      <Field placeholder="Search" value={search} onChangeText={setSearch} autoCorrect={false} accessibilityLabel="Search supplements" />
      <Choice label="Goal" options={GOAL_OPTIONS} value={goal} onChange={setGoal} />
      <Loaded query={catalog}>
        {(all) => {
          const groups = byTier(filterSupplements(all, search, goal || null));
          if (!groups.length) return <Text tone="dim">No matches.</Text>;
          return groups.map((g) => (
            <Card key={g.tier} title={TIERS[g.tier].name}>
              <Text size="small" tone="dim">{TIERS[g.tier].detail}</Text>
              <Divided>
                {g.items.map((s) => (
                  <ListRow key={s.id} title={`${s.name}${mine.has(s.id) ? ' ✓' : ''}`} onPress={() => open(s.id)}
                    label={`${s.name}, ${TIERS[s.tier].name}${mine.has(s.id) ? ', in your stack' : ''}`} />
                ))}
              </Divided>
            </Card>
          ));
        }}
      </Loaded>
    </Screen>
  );
}

/** One line until tapped, then dose, every day and a reminder time. */
function StackRow({ s, open, onToggle, onChange, onDetails }: {
  s: StackItem; open: boolean; onToggle: () => void; onChange: (p: StackIn) => void; onDetails?: () => void;
}) {
  const c = useColors();
  const units = useUnits();
  const [dose, setDose] = useState<string | null>(null);
  const detail = [shortDose(s.dose), s.auto ? 'Every day' : '', s.remind_at ? showTime(s.remind_at, units) : ''].filter(Boolean).join(' · ');
  return (
    <View>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={`${s.name}${detail ? `, ${detail}` : ''}. ${open ? 'Close' : 'Edit'}`}
        onPress={onToggle} style={({ pressed }) => pressed && { backgroundColor: c.field }}>
        <Row gap={space.m} style={{ minHeight: 44, paddingVertical: space.xs }}>
          <View style={{ flex: 1 }}><Text>{s.name}</Text>{detail ? <Text size="small" tone="dim" lines={1}>{detail}</Text> : null}</View>
          <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={c.dim} />
        </Row>
      </Pressable>
      {open ? (
        <View style={{ gap: space.s, paddingBottom: space.m }}>
          <Field label="Dose" value={dose ?? s.dose} onChangeText={setDose} maxLength={300} multiline={s.dose.length > 40}
            onBlur={() => { if (dose !== null && dose.trim() !== s.dose) onChange({ dose: dose.trim() }); setDose(null); }} />
          <Row>
            <Text style={{ flex: 1 }}>Log every day</Text>
            <Switch value={s.auto} onValueChange={(on) => onChange({ auto: on })} accessibilityLabel={`Log ${s.name} every day`} />
          </Row>
          <Row>
            <Text style={{ flex: 1 }}>Reminder</Text>
            {s.remind_at ? <TimeField value={s.remind_at} onChange={(t) => onChange({ remind_at: t })} label={`Reminder time for ${s.name}`} /> : null}
            <Switch value={!!s.remind_at} onValueChange={(on) => onChange({ remind_at: on ? '08:00' : null })} accessibilityLabel={`Remind me to take ${s.name}`} />
          </Row>
          <Row>
            {onDetails ? <Button title="Details" kind="plain" small onPress={onDetails} label={`Details for ${s.name}`} /> : null}
            <Spacer />
            <Button title="Remove" kind="plain" small onPress={() => removeFromStack(s.supplement_id, s.name)} label={`Remove ${s.name} from my stack`} />
          </Row>
        </View>
      ) : null}
    </View>
  );
}

/** For anything not in the catalog. */
function AddOwn({ taken }: { taken: Set<string> }) {
  const [form, setForm] = useState<{ name: string; dose: string } | null>(null);
  if (!form) return <Button title="Add your own" kind="plain" small onPress={() => setForm({ name: '', dose: '' })} />;
  const id = customId(form.name);
  const add = async () => {
    const done = await attempt(() => api.offline('PUT', `/stack/${encodeURIComponent(id)}`, { name: form.name.trim(), dose: form.dose.trim() }, { date: today() }));
    if (done !== undefined) setForm(null);
  };
  return (
    <View style={{ gap: space.s }}>
      <Field label="Name" value={form.name} onChangeText={(name) => setForm({ ...form, name })} placeholder="Magnesium glycinate" maxLength={60} autoFocus />
      <Field label="Dose" value={form.dose} onChangeText={(dose) => setForm({ ...form, dose })} placeholder="200 mg" maxLength={300} />
      {taken.has(id) ? <Text size="small" tone="dim">Already in your stack. Saving changes its dose.</Text> : null}
      <Row>
        <Button title="Cancel" kind="secondary" small onPress={() => setForm(null)} />
        <Button title="Add" small onPress={add} disabled={!form.name.trim()} />
      </Row>
    </View>
  );
}
