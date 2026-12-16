import { Stack, useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { Linking, View } from 'react-native';

import { useQuery } from '@/api/client';
import type { StackItem, Supplement } from '@/api/types';
import { articleHref, pubmedUrl } from '@/lib/citations';
import { today } from '@/lib/dates';
import { goBack } from '@/lib/nav';
import { EVIDENCE, GOALS, monthlyCost, TIERS } from '@/lib/supplement-info';
import { humanize } from '@/lib/trends';
import { Button, Card, Loaded, Notice, Row, Screen, Text } from '@/ui/kit';
import { addToStack, removeFromStack } from '@/ui/stack-actions';
import { space } from '@/ui/theme';

const goalName = (g: string) => GOALS.find((x) => x.value === g)?.label ?? humanize(g);

function List({ items }: { items: string[] }) {
  return <View style={{ gap: space.xs }}>{items.map((x, i) => <Text key={i}>• {x}</Text>)}</View>;
}

export default function SupplementDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const catalog = useQuery<Supplement[]>('/supplements');
  const stack = useQuery<StackItem[]>('/stack', { date: today() });
  const inStack = (stack.data ?? []).some((s) => s.supplement_id === id);


  return (
    <Screen query={catalog}>
      <Loaded query={catalog}>
        {(all) => {
          const s = all.find((x) => x.id === id);
          if (!s) return <Card><Text>This supplement isn't in the catalog any more.</Text><Button title="See all supplements" kind="secondary" onPress={() => goBack('/supplements')} /></Card>;
          const warn = s.avoid_if.length > 0 || s.interactions.length > 0;
          return (
            <>
              <Stack.Screen options={{ title: s.name }} />
              <Card>
                <Text size="title">{s.name}</Text>
                <Text tone="accent" bold>{TIERS[s.tier].name}</Text>
                <Text size="small" tone="dim">{TIERS[s.tier].detail}</Text>
                <Text>{s.summary}</Text>
                <Text size="small" tone="dim">{EVIDENCE[s.evidence]}</Text>
              </Card>

              {warn ? (
                <Card title="Check before taking">
                  {s.avoid_if.length ? <><Text bold>Avoid if</Text><List items={s.avoid_if} /></> : null}
                  {s.interactions.length ? <><Text bold>Interacts with</Text><List items={s.interactions} /></> : null}
                  <Notice tone="warn">If any of these apply to you, ask your doctor before taking it.</Notice>
                </Card>
              ) : null}

              <Card>
                {inStack ? (
                  <>
                    <Text tone="good">In your stack.</Text>
                    <Button title="Remove from my stack" kind="secondary" onPress={() => removeFromStack(s.id, s.name)} />
                  </>
                ) : <Button title="Add to my stack" onPress={() => addToStack(s)} />}
              </Card>

              <Card title="How to take it">
                <Text><Text bold>Dose: </Text>{s.dose}</Text>
                <Text><Text bold>Timing: </Text>{s.timing}</Text>
                {s.quality ? <Text><Text bold>What to buy: </Text>{s.quality}</Text> : null}
                {s.monthly_cost_usd != null ? <Text><Text bold>Cost: </Text>{monthlyCost(s.monthly_cost_usd)}</Text> : null}
              </Card>

              <Card title="What it does">
                <Text>{s.effect}</Text>
                {s.best_for.length ? <Text size="small" tone="dim">Best for: {s.best_for.map(goalName).join(', ')}</Text> : null}
                <Text size="small" tone="dim">Category: {humanize(s.category)}</Text>
              </Card>

              {s.take_if.length ? <Card title="Worth taking if"><List items={s.take_if} /></Card> : null}

              <Card title="Research">
                {s.pmids.length ? (
                  <Row wrap>
                    {s.pmids.map((p) => <Button key={p} title={`PubMed ${p}`} kind="plain" onPress={() => Linking.openURL(pubmedUrl(p))} label={`Open study ${p} on PubMed`} />)}
                  </Row>
                ) : <Text tone="dim">No studies listed.</Text>}
                {s.doc ? <Button title="Read the full article" kind="secondary" onPress={() => router.push(articleHref(s.doc) as Href)} /> : null}
              </Card>
            </>
          );
        }}
      </Loaded>
    </Screen>
  );
}
