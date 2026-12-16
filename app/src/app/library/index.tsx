import { useRouter, type Href } from 'expo-router';
import { useEffect, useState } from 'react';

import { useQuery } from '@/api/client';
import type { LibraryEntry } from '@/api/types';
import { articleHref } from '@/lib/citations';
import { humanize } from '@/lib/trends';
import { Card, Divided, Field, ListRow, Loaded, Screen, Text } from '@/ui/kit';

export default function Library() {
  const router = useRouter();
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 350);
    return () => clearTimeout(t);
  }, [text]);

  const all = useQuery<LibraryEntry[]>('/library');
  const found = useQuery<LibraryEntry[]>(q ? '/library' : null, { q });
  const open = (slug: string) => router.push(articleHref(slug) as Href);

  return (
    <Screen query={q ? found : all}>
      <Field placeholder="Search the library" value={text} onChangeText={setText} autoCorrect={false} returnKeyType="search" accessibilityLabel="Search the library"
        onSubmitEditing={() => setQ(text.trim())} />
      {q ? (
        <Loaded query={found}>
          {(hits) => hits.length ? (
            <Card>
              <Divided>
                {hits.map((h, i) => (
                  <ListRow key={`${h.slug}#${h.section ?? i}`} title={h.section ? `${h.title}: ${h.section}` : h.title} detail={oneLine(h.summary)} onPress={() => open(h.slug)} label={h.title} />
                ))}
              </Divided>
            </Card>
          ) : <Text tone="dim">Nothing found for “{q}”. Try fewer or simpler words.</Text>}
        </Loaded>
      ) : (
        <Loaded query={all}>
          {(docs) => {
            const groups = new Map<string, LibraryEntry[]>();
            for (const d of docs) {
              const key = d.category || d.slug.split('/')[0] || 'other';
              groups.set(key, [...(groups.get(key) ?? []), d]);
            }
            if (!groups.size) return <Text tone="dim">The library is empty.</Text>;
            return [...groups].sort(([a], [b]) => a.localeCompare(b)).map(([cat, list]) => (
              <Card key={cat} title={humanize(cat)}>
                <Divided>
                  {list.map((d) => <ListRow key={d.slug} title={d.title || d.slug} detail={oneLine(d.summary)} onPress={() => open(d.slug)} label={d.title || d.slug} />)}
                </Divided>
              </Card>
            ));
          }}
        </Loaded>
      )}
    </Screen>
  );
}

/** Search hits carry raw section text; keep the list readable. */
function oneLine(text: string): string {
  const t = text.replace(/\s*\[S?\d+(?:,\s*S?\d+)*\]/g, '').replace(/[#*_`]/g, '').replace(/\s+/g, ' ').trim();
  return t.length > 140 ? `${t.slice(0, 139).trimEnd()}…` : t;
}
