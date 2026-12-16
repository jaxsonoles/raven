/** Which reminders the phone gets, and when. Supplement times are set on each supplement. */
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, Switch, View } from 'react-native';

import { api, useQuery } from '@/api/client';
import type { Reminders } from '@/api/types';
import { useGym } from '@/lib/gym-arrival';
import { askPermission, usePermission } from '@/lib/reminders-sync';
import { attempt, Button, Card, confirm, Divided, ListRow, Loaded, Notice, Row, Screen, Text } from '@/ui/kit';
import { TimeField } from '@/ui/time-field';
import { space } from '@/ui/theme';

type Kind = 'log_food' | 'behind' | 'weigh_in' | 'workout';
const KINDS: { key: Kind; label: string; detail: string; time: string }[] = [
  { key: 'log_food', label: 'Log food', detail: 'If nothing is logged', time: '13:00' },
  { key: 'behind', label: 'Behind on the day', detail: 'Protein or calories to go', time: '18:30' },
  { key: 'weigh_in', label: 'Weigh in', detail: 'Every few days', time: '08:00' },
  { key: 'workout', label: 'Workout', detail: 'When one is due', time: '16:30' },
];

export default function RemindersScreen() {
  const router = useRouter();
  const query = useQuery<Reminders>('/reminders');
  const [permission, ask] = usePermission();
  const [local, setLocal] = useState<Partial<Reminders>>({});
  useEffect(() => { if (permission === 'undetermined') ask(); }, [permission, ask]);
  useEffect(() => setLocal({}), [query.data]);

  const change = (patch: Partial<Reminders>) => {
    setLocal((l) => ({ ...l, ...patch }));
    if (Object.values(patch).some((v) => v)) void askPermission();
    void attempt(() => api.offline('PUT', '/reminders', patch));
  };

  return (
    <Screen query={query}>
      {permission === 'denied' ? (
        <Card>
          <Text>Notifications are off for Raven.</Text>
          <Button kind="secondary" title="Open Settings" onPress={() => Linking.openSettings()} />
        </Card>
      ) : null}
      {permission === 'web' ? <Notice>Reminders work in the iPhone app.</Notice> : null}
      <Loaded query={query}>
        {(saved) => {
          const r = { ...saved, ...local };
          return (
            <>
              <Card>
                <Row>
                  <Text style={{ flex: 1 }}>Reminders</Text>
                  <Switch value={r.enabled} onValueChange={(on) => change({ enabled: on })} accessibilityLabel="Reminders" />
                </Row>
              </Card>
              {r.enabled ? (
                <Card>
                  <Divided>
                    {KINDS.map((k) => {
                      const at = r[k.key];
                      return (
                        <Row key={k.key} gap={space.m} style={{ minHeight: 52, paddingVertical: space.xs }}>
                          <View style={{ flex: 1 }}>
                            <Text>{k.label}</Text>
                            <Text size="small" tone="dim">{k.detail}</Text>
                          </View>
                          {at ? <TimeField value={at} onChange={(t) => change({ [k.key]: t })} label={`${k.label} time`} /> : null}
                          <Switch value={!!at} onValueChange={(on) => change({ [k.key]: on ? k.time : null })} accessibilityLabel={k.label} />
                        </Row>
                      );
                    })}
                  </Divided>
                </Card>
              ) : null}
              {r.enabled && permission !== 'web' ? <GymCard /> : null}
              <Card>
                <ListRow title="Supplements" detail="Set a time on each one" onPress={() => router.push('/supplements')} />
              </Card>
            </>
          );
        }}
      </Loaded>
    </Screen>
  );
}

/** Set once, at the gym. After that iOS notices each arrival, and the switch turns it off without losing the place. */
function GymCard() {
  const { gym, always, setHere, setOn } = useGym();
  const save = () => attempt(async () => {
    if (gym && !(await confirm('Move your gym here?', 'Raven will remind you when you arrive where you are now.', 'Move'))) return;
    await setHere();
    await askPermission();
  });
  const turn = (on: boolean) => void attempt(async () => {
    await setOn(on);
    if (on) await askPermission();
  });

  return (
    <Card>
      <Row gap={space.m} style={{ minHeight: 52 }}>
        <View style={{ flex: 1 }}>
          <Text>At the gym</Text>
          <Text size="small" tone="dim">{gym ? 'When you arrive' : "Set this while you're there"}</Text>
        </View>
        {gym ? <Switch value={gym.on} onValueChange={turn} accessibilityLabel="At the gym" /> : <Button title="I'm here" kind="secondary" small onPress={save} />}
      </Row>
      {gym?.on && always === false ? (
        <>
          <Text size="small">Set Location to Always, or Raven can't tell when you arrive.</Text>
          <Button kind="secondary" title="Open Settings" onPress={() => Linking.openSettings()} />
        </>
      ) : null}
      {gym?.on ? <Button title="Move it to where I am" kind="plain" small onPress={save} /> : null}
    </Card>
  );
}
