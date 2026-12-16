import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';

import { api, type PickedPhoto } from '@/api/client';
import type { MenuAdvice, MenuPick } from '@/api/types';
import { today } from '@/lib/dates';
import { itemFromPick, macroLine, type MealPrefill } from '@/lib/food';
import { pickPhotos } from '@/lib/photos';
import { Button, Card, Field, Notice, Screen, Text, attempt, tell } from '@/ui/kit';
import { Busy, Photos } from '@/ui/meal-editor';

const MAX_PAGES = 6;

export default function Menu() {
  const router = useRouter();
  const params = useLocalSearchParams<{ date?: string }>();
  const date = params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date) ? params.date : today();
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [advice, setAdvice] = useState<MenuAdvice | null>(null);

  const addPhotos = (from: 'camera' | 'library') => attempt(async () => {
    const got = await pickPhotos(from, MAX_PAGES - photos.length);
    setPhotos((p) => [...p, ...got].slice(0, MAX_PAGES));
  });
  const ready = photos.length > 0 || text.trim().length >= 10;

  const scan = async () => {
    if (!ready) return tell('Nothing to read yet', 'Add a photo of the menu or paste its text.');
    const body = [text.trim(), note.trim() ? `Note from me: ${note.trim()}` : ''].filter(Boolean).join('\n\n');
    if (body.length > 2000) return tell('That text is long', 'Paste just the part of the menu you are choosing from, up to 2,000 characters.');
    setBusy(true);
    try {
      const a = await attempt(() => api.form<MenuAdvice>('/menu/scan', { date, text: body }, photos));
      if (a) setAdvice(a);
    } finally {
      setBusy(false);
    }
  };

  const choose = (pick: MenuPick) => {
    const prefill: MealPrefill = {
      title: pick.name, items: [itemFromPick(pick)], source: 'menu', note: pick.order_it_like ? `Order it: ${pick.order_it_like}` : '',
      basis: pick.from_menu ? 'Menu calories.' : 'Estimated from menu.',
    };
    router.push({ pathname: '/log-food', params: { date, prefill: JSON.stringify(prefill) } });
  };

  if (advice) {
    return (
      <Screen>
        {!advice.is_menu ? (
          <Card>
            <Text>Doesn't look like a menu. Try a clearer photo or paste the text.</Text>
            <Button title="Try again" kind="secondary" onPress={() => setAdvice(null)} />
          </Card>
        ) : (
          <>
            {advice.allergy_warning ? <Notice tone="warn">Allergy check: {advice.allergy_warning}</Notice> : null}
            <Card>
              {advice.restaurant ? <Text size="heading">{advice.restaurant}</Text> : null}
              <Text>{advice.summary}</Text>
            </Card>
            {advice.picks.map((p, i) => (
              <Card key={`${p.name}-${i}`}>
                <Text size="heading">{i === 0 ? `Best: ${p.name}` : p.name}</Text>
                <Text tone="dim">{macroLine(p)} · {p.from_menu ? 'menu' : 'est.'}</Text>
                <Text>{p.why}</Text>
                {p.order_it_like ? <Text><Text bold>Order: </Text>{p.order_it_like}</Text> : null}
                <Button title="Log this" label={`Log ${p.name}`} onPress={() => choose(p)} />
              </Card>
            ))}
            {advice.skip.length ? (
              <Card title="Skip">
                {advice.skip.map((s, i) => <Text key={`${s.name}-${i}`}><Text bold>{s.name}: </Text>{s.why}</Text>)}
              </Card>
            ) : null}
            <Button title="Another menu" kind="plain" onPress={() => setAdvice(null)} />
          </>
        )}
      </Screen>
    );
  }

  return (
    <Screen footer={<Button title="Scan menu" onPress={scan} busy={busy} disabled={!ready} />}>
      {busy ? <Busy wording="Reading menu… up to a minute" /> : null}
      <Photos photos={photos} max={MAX_PAGES} onAdd={addPhotos} onRemove={(i) => setPhotos((p) => p.filter((_, n) => n !== i))} />
      <Field label="Paste menu" value={text} onChangeText={setText} multiline editable={!busy} />
      <Field label="Note (optional)" placeholder="Splitting an appetizer" value={note} onChangeText={setNote} editable={!busy} />
    </Screen>
  );
}
