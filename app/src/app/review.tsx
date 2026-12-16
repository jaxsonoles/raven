import { useState } from 'react';
import { View } from 'react-native';

import { api, useQuery } from '@/api/client';
import type { Citation, Review as ReviewData } from '@/api/types';
import { niceDay, today } from '@/lib/dates';
import { CiteSheet, pickCitation } from '@/ui/cite-sheet';
import { Button, Card, Loaded, Notice, Row, Screen, Spacer, Text, attempt } from '@/ui/kit';
import { Markdown } from '@/ui/markdown';
import { space } from '@/ui/theme';

export default function Review() {
  const review = useQuery<ReviewData | null>('/reviews/latest');
  const [writing, setWriting] = useState(false);
  const [cites, setCites] = useState<Citation[] | null>(null);

  const write = async () => {
    setWriting(true);
    await attempt(() => api.slowPost<ReviewData>('/reviews', {}, { date: today() }));
    setWriting(false);
  };

  return (
    <Screen query={review}>
      <Loaded query={review} empty={<Card><Text tone="dim">No review yet. Raven looks at your last 7 days of food, weight and training and writes a short plan for next week.</Text></Card>}>
        {(r) => {
          const cite = (ns: string[]) => { const hit = pickCitation(r.citations, ns); if (hit.length) setCites(hit); };
          const md = (text: string) => <Markdown text={text} onCite={cite} />;
          const list = (items: string[]) => <View style={{ gap: space.xs }}>{items.map((x, i) => <Markdown key={i} text={`- ${x}`} onCite={cite} />)}</View>;
          return (
            <>
              <Card>
                <Text size="small" tone="dim">Week ending {niceDay(r.date)}</Text>
                <Text size="title">{r.headline}</Text>
              </Card>
              {r.went_well.length ? <Card title="Went well">{list(r.went_well)}</Card> : null}
              {r.work_on.length ? <Card title="To work on">{list(r.work_on)}</Card> : null}
              {r.next_week.length ? <Card title="Next week">{list(r.next_week)}</Card> : null}
              {r.nutrition ? <Card title="Nutrition">{md(r.nutrition)}</Card> : null}
              {r.training ? <Card title="Training">{md(r.training)}</Card> : null}
              {r.data_gaps ? <Card title="Missing data">{md(r.data_gaps)}</Card> : null}
              {r.citations.length ? (
                <Row><Button title={`Sources (${r.citations.length})`} kind="plain" onPress={() => setCites(r.citations)} label="Show the sources for this review" /><Spacer /></Row>
              ) : null}
            </>
          );
        }}
      </Loaded>
      {writing ? <Notice>Writing your review. This can take up to a minute.</Notice> : null}
      <Button title="Write this week's review" onPress={write} busy={writing} />
      <CiteSheet citations={cites} onClose={() => setCites(null)} />
    </Screen>
  );
}
