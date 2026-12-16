import { useRouter, type Href } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { api, useQuery } from '@/api/client';
import type { StackItem, Supplement, SupplementPlan } from '@/api/types';
import { niceDay, today } from '@/lib/dates';
import { byTier, cautions, filterSupplements, GOALS, monthlyCost, PRIORITY, TIERS } from '@/lib/supplement-info';
import { humanize } from '@/lib/trends';
import { Button, Card, Choice, Divided, Field, ListRow, Loaded, Notice, Row, Screen, Spacer, Text, attempt } from '@/ui/kit';
import { addToStack, removeFromStack } from '@/ui/stack-actions';
import { space } from '@/ui/theme';

const GOAL_OPTIONS = [{ value: '', label: 'All goals' }, ...GOALS] as const;

export default function Supplements() {
  const router = useRouter();
  const stack = useQuery<StackItem[]>('/stack', { date: today() });
  const catalog = useQuery<Supplement[]>('/supplements');
  const plan = useQuery<SupplementPlan | null>('/supplements/plan');
  const [building, setBuilding] = useState(false);
  const [search, setSearch] = useState('');
  const [goal, setGoal] = useState<string>('');

  const byId = new Map((catalog.data ?? []).map((s) => [s.id, s]));
  const mine = new Set((stack.data ?? []).map((s) => s.supplement_id));
  const open = (id: string) => router.push(`/supplement/${encodeURIComponent(id)}` as Href);
  const nameOf = (id: string) => byId.get(id)?.name ?? humanize(id);

  const build = async () => {
    setBuilding(true);
    await attempt(() => api.slowPost<SupplementPlan>('/supplements/plan', {}, { date: today() }));
    setBuilding(false);
  };

  const remove = (s: StackItem) => removeFromStack(s.supplement_id, s.name);

  return (
    <Screen onRefresh={() => Promise.all([stack.reload(), catalog.reload(), plan.reload()])}>
      <Card title="My stack">
        <Loaded query={stack}>
          {(items) => items.length ? (
            <Divided>
              {items.map((s) => (
                <ListRow key={s.supplement_id} title={s.name} detail={[s.dose, s.timing].filter(Boolean).join(' · ')}
                  right={<Button title="Remove" kind="plain" onPress={() => remove(s)} label={`Remove ${s.name} from my stack`} />} />
              ))}
            </Divided>
          ) : <Text tone="dim">Nothing yet. Add supplements from your plan or the list below.</Text>}
        </Loaded>
      </Card>

      <Card title="My plan">
        <Loaded query={plan} empty={<Text tone="dim">Raven can suggest what is worth taking based on your goals, diet, conditions and medicines.</Text>}>
          {(p) => (
            <View style={{ gap: space.m }}>
              <Text size="small" tone="dim">Made {niceDay(p.date)}</Text>
              <Text>{p.summary}</Text>
              {p.picks.map((pick) => {
                const s = byId.get(pick.supplement_id);
                const warn = s ? cautions(s).length : 0;
                return (
                  <Card key={pick.supplement_id} style={{ padding: 0 }}>
                    <Row><Text bold>{nameOf(pick.supplement_id)}</Text><Spacer /><Text size="small" tone="accent" bold>{PRIORITY[pick.priority]}</Text></Row>
                    <Text>{pick.why}</Text>
                    {s ? <Text size="small" tone="dim">{[s.dose, s.timing, monthlyCost(s.monthly_cost_usd)].filter(Boolean).join(' · ')}</Text> : null}
                    {warn ? <Text size="small" tone="warn">Has {warn} caution{warn > 1 ? 's' : ''}. Read them before adding.</Text> : null}
                    <Row wrap>
                      {mine.has(pick.supplement_id) ? <Text size="small" tone="good">In your stack</Text>
                        : s ? <Button title="Add to my stack" kind="secondary" onPress={() => addToStack(s)} label={`Add ${s.name} to my stack`} /> : null}
                      <Button title="Details" kind="plain" onPress={() => open(pick.supplement_id)} label={`Details for ${nameOf(pick.supplement_id)}`} />
                    </Row>
                  </Card>
                );
              })}
              {p.food_first.length ? (
                <View style={{ gap: space.xs }}>
                  <Text bold>Food first</Text>
                  {p.food_first.map((f, i) => <Text key={i}>• {f}</Text>)}
                </View>
              ) : null}
              {p.skip.length ? (
                <View style={{ gap: space.xs }}>
                  <Text bold>You can skip</Text>
                  {p.skip.map((x) => <Text key={x.supplement_id}><Text bold>{nameOf(x.supplement_id)}:</Text> {x.why}</Text>)}
                </View>
              ) : null}
            </View>
          )}
        </Loaded>
        {building ? <Notice>Building your plan. This can take up to a minute.</Notice> : null}
        <Button title={plan.data ? 'Build a new plan' : 'Build my plan'} onPress={build} busy={building} />
        <Text size="small" tone="dim">Suggestions, not medical advice. Check with your doctor if you take medicines or have a condition.</Text>
      </Card>

      <Text size="title">All supplements</Text>
      <Field placeholder="Search supplements" value={search} onChangeText={setSearch} autoCorrect={false} accessibilityLabel="Search supplements" />
      <Choice label="Goal" options={GOAL_OPTIONS} value={goal} onChange={setGoal} />
      <Loaded query={catalog}>
        {(all) => {
          const groups = byTier(filterSupplements(all, search, goal || null));
          if (!groups.length) return <Text tone="dim">No supplements match. Try another word or goal.</Text>;
          return groups.map((g) => (
            <Card key={g.tier} title={TIERS[g.tier].name}>
              <Text size="small" tone="dim">{TIERS[g.tier].detail}</Text>
              <Divided>
                {g.items.map((s) => (
                  <ListRow key={s.id} title={`${s.name}${mine.has(s.id) ? ' (in your stack)' : ''}`} detail={s.summary} onPress={() => open(s.id)} label={`${s.name}, ${TIERS[s.tier].name}`} />
                ))}
              </Divided>
            </Card>
          ));
        }}
      </Loaded>
    </Screen>
  );
}
