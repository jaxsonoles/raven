import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { useQuery } from '@/api/client';
import type { LibraryDoc } from '@/api/types';
import { splitSources } from '@/lib/citations';
import { Button, Card, Loaded, Row, Screen, Spacer, Text } from '@/ui/kit';
import { Markdown } from '@/ui/markdown';
import { space } from '@/ui/theme';

export default function Article() {
  const { slug } = useLocalSearchParams<{ slug: string[] | string }>();
  const parts = (Array.isArray(slug) ? slug : String(slug ?? '').split('/')).filter(Boolean);
  const doc = useQuery<LibraryDoc>(parts.length ? `/library/${parts.map(encodeURIComponent).join('/')}` : null);
  const [picked, setPicked] = useState<string[] | null>(null);

  const split = doc.data ? splitSources(doc.data.body) : null;
  const footer = picked ? (
    <View style={{ gap: space.s, width: '100%', maxWidth: 640, alignSelf: 'center' }}>
      <Row><Text bold>{picked.length === 1 ? `Source ${picked[0]}` : 'Sources'}</Text><Spacer /><Button title="Close" kind="plain" onPress={() => setPicked(null)} label="Close source" /></Row>
      {picked.map((id) => {
        const source = split?.sources.find((s) => s.id === id);
        return source ? <Markdown key={id} text={picked.length === 1 ? source.line : `- [${id}] ${source.line}`} />
          : <Text key={id} tone="dim">Source {id} isn't listed in the article.</Text>;
      })}
    </View>
  ) : undefined;

  return (
    <Screen query={doc} footer={footer}>
      <Loaded query={doc}>
        {(d) => {
          const { prose, sources } = split ?? splitSources(d.body);
          return (
            <>
              <Stack.Screen options={{ title: d.title || 'Article' }} />
              <Card>
                <Markdown text={prose} onCite={(ns) => { if (ns.length) setPicked(ns.map((n) => `S${n}`)); }} />
                {d.last_reviewed ? <Text size="small" tone="dim">Last reviewed {longDate(d.last_reviewed)}</Text> : null}
              </Card>
              {sources.length ? (
                <Card title="Sources">
                  {sources.map((s) => <Markdown key={s.id} text={`- [${s.id}] ${s.line}`} />)}
                </Card>
              ) : null}
            </>
          );
        }}
      </Loaded>
    </Screen>
  );
}

function longDate(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  if (!y || !m || !d) return day;
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });
}
