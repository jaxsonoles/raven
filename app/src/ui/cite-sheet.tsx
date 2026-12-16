/** Shows cited knowledge-base sections: title, section, source lines with PubMed links, and a way into the full article. */
import { useRouter, type Href } from 'expo-router';
import { Modal, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Citation } from '@/api/types';
import { articleHref } from '@/lib/citations';
import { Button, Card, Row, Spacer, Text } from './kit';
import { Markdown } from './markdown';
import { space, useColors } from './theme';

export function CiteSheet({ citations, onClose }: { citations: Citation[] | null; onClose: () => void }) {
  const c = useColors();
  const inset = useSafeAreaInsets();
  const router = useRouter();
  const open = (doc: string) => { onClose(); router.push(articleHref(doc) as Href); };
  return (
    <Modal visible={!!citations} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable accessibilityRole="button" accessibilityLabel="Close sources" style={{ flex: 1, backgroundColor: '#0006' }} onPress={onClose} />
      <View style={{ maxHeight: '80%', backgroundColor: c.bg, borderTopLeftRadius: 16, borderTopRightRadius: 16, paddingBottom: inset.bottom }}>
        <Row style={{ paddingHorizontal: space.l, paddingTop: space.m }}>
          <Text size="heading">{citations?.length === 1 ? 'Source' : 'Sources'}</Text><Spacer />
          <Button title="Done" kind="plain" onPress={onClose} label="Close sources" />
        </Row>
        <ScrollView contentContainerStyle={{ padding: space.l, gap: space.m, width: '100%', maxWidth: 640, alignSelf: 'center' }}>
          {(citations ?? []).map((x) => (
            <Card key={`${x.n}-${x.doc}-${x.section}`}>
              <Text size="small" tone="dim">[{x.n}]</Text>
              <Text bold>{x.title}</Text>
              {x.section ? <Text size="small" tone="dim">{x.section}</Text> : null}
              {x.sources.length ? x.sources.map((s, i) => <Markdown key={i} text={`- ${s}`} />) : <Text size="small" tone="dim">No study listed for this section.</Text>}
              <Button title="Read the article" kind="secondary" onPress={() => open(x.doc)} label={`Read the article: ${x.title}`} />
            </Card>
          ))}
        </ScrollView>
      </View>
    </Modal>
  );
}

/** Finds what a tapped [2] or [1, 3] refers to. */
export const pickCitation = (all: readonly Citation[], ns: readonly string[]) => all.filter((x) => ns.includes(String(x.n)));
