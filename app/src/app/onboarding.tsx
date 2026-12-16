import { useRouter } from 'expo-router';
import { useState } from 'react';

import { api } from '@/api/client';
import type { Profile } from '@/api/types';
import { today } from '@/lib/dates';
import { draftFromProfile, toProfile, type ProfileDraft, type Section } from '@/lib/profile-draft';
import { useSession } from '@/lib/session';
import { fromKg, parseNumber, toKg, weightUnit } from '@/lib/units';
import { attempt, Button, Card, Field, Notice, Row, Screen, Text } from '@/ui/kit';
import { ProfileForm } from '@/ui/profile-form';

const DEFAULTS: Profile = {
  name: '', sex: 'male', birth_date: '', height_cm: 178, body_fat_pct: null, goal: 'recomp', pace: 'moderate', target_weight_kg: null,
  activity: 'light', experience: 'beginner', days_per_week: 3, session_minutes: 60, equipment: 'gym', diet_style: 'No specific diet',
  allergies: '', dislikes: '', conditions: '', medications: '', units: 'us', onboarded: false,
};

const STEPS: { title: string; intro: string; sections: Section[] }[] = [
  { title: 'The basics', intro: 'Used to estimate how much you burn each day.', sections: ['basics'] },
  { title: 'Goal and training', intro: 'Sets your calorie target and the kind of plan Raven suggests.', sections: ['goal', 'training'] },
  { title: 'Food', intro: 'So meal ideas and menu picks fit how you eat.', sections: ['food'] },
  { title: 'Health notes', intro: 'Optional, and only kept on your own server.', sections: ['health'] },
];

function weightProblem(text: string, units: Profile['units']): string | null {
  const n = parseNumber(text);
  if (n === null) return 'Enter your current weight. Your targets start from it.';
  const kg = toKg(n, units);
  return kg < 30 || kg > 350 ? `Check your weight in ${weightUnit(units)}.` : null;
}

export default function Onboarding() {
  const router = useRouter();
  const { profile, saveProfile } = useSession();
  // A server that already has a partial profile keeps it; a fresh one starts blank where a default would be a guess.
  const [draft, setDraft] = useState<ProfileDraft>(() => {
    const d = draftFromProfile({ ...DEFAULTS, ...profile, birth_date: profile?.birth_date ?? '' });
    return profile?.name ? d : { ...d, birthMonth: '', birthDay: '', birthYear: '', heightFt: '', heightIn: '', heightCm: '' };
  });
  const [weight, setWeight] = useState('');
  const [step, setStep] = useState(0);
  const [problem, setProblem] = useState('');
  const current = STEPS[step]!;
  const last = step === STEPS.length - 1;

  const problemIn = (sections: Section[]): string | null =>
    toProfile(draft, today()).problems.find((p) => sections.includes(p.section))?.message
    ?? (sections.includes('basics') ? weightProblem(weight, draft.units) : null);

  const changeDraft = (d: ProfileDraft) => {
    // The weight box sits outside the form, so convert it here when the units change, like the form's own fields.
    const n = parseNumber(weight);
    if (d.units !== draft.units && n !== null) setWeight(String(Number(fromKg(toKg(n, draft.units), d.units).toFixed(1))));
    setDraft(d);
    setProblem('');
  };

  const next = () => {
    const found = problemIn(current.sections);
    setProblem(found ?? '');
    if (!found) setStep(step + 1);
  };

  const finish = async () => {
    for (const [i, s] of STEPS.entries()) {
      const found = problemIn(s.sections);
      if (found) { setStep(i); setProblem(found); return; }
    }
    const { profile: p } = toProfile(draft, today());
    const n = parseNumber(weight);
    if (!p || n === null) return;
    const kg = toKg(n, draft.units);
    await attempt(async () => {
      const ready = { ...p, onboarded: true };
      const day = today();
      // Profile first, so the first weigh-in builds targets from it. saveProfile comes last because it opens the app.
      await api.put('/profile', ready, { date: day });
      await api.offline('PUT', `/weights/${day}`, { kg: Math.round(kg * 100) / 100, body_fat_pct: p.body_fat_pct });
      await saveProfile(ready);
      router.replace('/today');
    });
  };

  return (
    <Screen key={step} footer={
      <Row>
        {step > 0 ? <Button title="Back" kind="secondary" onPress={() => { setProblem(''); setStep(step - 1); }} /> : null}
        <Row style={{ flex: 1, justifyContent: 'flex-end' }}>
          {last ? <Button title="Finish" onPress={finish} /> : <Button title="Next" onPress={next} />}
        </Row>
      </Row>
    }>
      <Card>
        <Text size="small" tone="dim">Step {step + 1} of {STEPS.length}</Text>
        <Text size="title">{current.title}</Text>
        <Text tone="dim">{current.intro}</Text>
      </Card>

      <ProfileForm draft={draft} onChange={changeDraft} sections={current.sections} />

      {current.sections.includes('basics') ? (
        <Card title="Current weight">
          <Field label={`Weight (${weightUnit(draft.units)})`} value={weight} onChangeText={(t) => { setWeight(t); setProblem(''); }} keyboardType="decimal-pad" />
        </Card>
      ) : null}

      {last ? <Notice>Raven is a coach, not medical care. See a doctor before training hard if you get chest pain, have fainted or had dizzy spells in the last year, or have been told to exercise only under supervision.</Notice> : null}
      {problem ? <Notice tone="warn">{problem}</Notice> : null}
    </Screen>
  );
}
