/** Every Profile field, in sections. Onboarding shows a few sections per step; Settings shows them all. */
import type { Profile } from '@/api/types';
import { DIETS, switchUnits, type ProfileDraft, type Section } from '@/lib/profile-draft';
import { weightUnit } from '@/lib/units';
import { Card, Choice, Field, Row, Text } from './kit';
import { space } from './theme';

export const ALL_SECTIONS: readonly Section[] = ['basics', 'goal', 'training', 'food', 'health'];

const opts = <T extends string | number>(pairs: [T, string][]) => pairs.map(([value, label]) => ({ value, label }));
const GOALS = opts<Profile['goal']>([['lose_fat', 'Lose fat'], ['build_muscle', 'Build muscle'], ['recomp', 'Lose fat and build muscle'], ['strength', 'Get stronger'], ['endurance', 'Endurance'], ['health', 'General health']]);
const PACES = opts<Profile['pace']>([['slow', 'Slow and easy'], ['moderate', 'Steady'], ['fast', 'Fast']]);
const ACTIVITY = opts<Profile['activity']>([['sedentary', 'Mostly sitting'], ['light', 'Some walking'], ['moderate', 'On my feet a lot'], ['high', 'Physical work']]);
const EXPERIENCE = opts<Profile['experience']>([['beginner', 'New to lifting'], ['intermediate', '1-3 years'], ['advanced', '3+ years']]);
const EQUIPMENT = opts<Profile['equipment']>([['gym', 'Full gym'], ['dumbbells', 'Dumbbells'], ['bodyweight', 'Bodyweight only']]);
const DAYS = opts<number>([0, 1, 2, 3, 4, 5, 6, 7].map((n) => [n, String(n)]));
const MINUTES = [20, 30, 45, 60, 75, 90, 120];

export function ProfileForm({ draft, onChange, sections = ALL_SECTIONS }: { draft: ProfileDraft; onChange: (d: ProfileDraft) => void; sections?: readonly Section[] }) {
  const set = <K extends keyof ProfileDraft>(key: K) => (value: ProfileDraft[K]) => onChange({ ...draft, [key]: value });
  const us = draft.units === 'us';
  const show = (s: Section) => sections.includes(s);
  const minutes = opts<number>((MINUTES.includes(draft.session_minutes) ? MINUTES : [...MINUTES, draft.session_minutes].sort((a, b) => a - b)).map((m) => [m, `${m} min`]));

  return (
    <>
      {show('basics') ? (
        <Card title="About you">
          <Field label="First name" value={draft.name} onChangeText={set('name')} autoComplete="given-name" textContentType="givenName" />
          <Choice label="Units" value={draft.units} onChange={(u) => onChange(switchUnits(draft, u))}
            options={[{ value: 'us', label: 'US (lb, ft, mi)' }, { value: 'metric', label: 'Metric (kg, cm, km)' }]} />
          <Choice label="Sex (for calorie estimates)" value={draft.sex} onChange={set('sex')} options={[{ value: 'male', label: 'Male' }, { value: 'female', label: 'Female' }]} />
          <Text size="small" tone="dim">Birth date</Text>
          <Row>
            <Small label="Month" placeholder="MM" value={draft.birthMonth} onChangeText={set('birthMonth')} />
            <Small label="Day" placeholder="DD" value={draft.birthDay} onChangeText={set('birthDay')} />
            <Small label="Year" placeholder="YYYY" value={draft.birthYear} onChangeText={set('birthYear')} wide />
          </Row>
          {us ? (
            <>
              <Text size="small" tone="dim">Height</Text>
              <Row>
                <Small label="Feet" placeholder="ft" value={draft.heightFt} onChangeText={set('heightFt')} />
                <Small label="Inches" placeholder="in" value={draft.heightIn} onChangeText={set('heightIn')} />
              </Row>
            </>
          ) : <Field label="Height (cm)" value={draft.heightCm} onChangeText={set('heightCm')} keyboardType="decimal-pad" />}
          <Field label="Body fat % (optional)" value={draft.bodyFat} onChangeText={set('bodyFat')} keyboardType="decimal-pad" hint="Only if you have a decent measurement. A guess is worse than blank." />
        </Card>
      ) : null}

      {show('goal') ? (
        <Card title="Goal">
          <Choice label="Main goal" options={GOALS} value={draft.goal} onChange={set('goal')} />
          <Choice label="Pace" options={PACES} value={draft.pace} onChange={set('pace')} />
          <Field label={`Target weight in ${weightUnit(draft.units)} (optional)`} value={draft.targetWeight} onChangeText={set('targetWeight')} keyboardType="decimal-pad" />
        </Card>
      ) : null}

      {show('training') ? (
        <Card title="Training">
          <Choice label="Daily activity outside the gym" options={ACTIVITY} value={draft.activity} onChange={set('activity')} />
          <Choice label="Lifting experience" options={EXPERIENCE} value={draft.experience} onChange={set('experience')} />
          <Choice label="Training days a week" options={DAYS} value={draft.days_per_week} onChange={set('days_per_week')} />
          <Choice label="Time per session" options={minutes} value={draft.session_minutes} onChange={set('session_minutes')} />
          <Choice label="Equipment" options={EQUIPMENT} value={draft.equipment} onChange={set('equipment')} />
        </Card>
      ) : null}

      {show('food') ? (
        <Card title="Food">
          <Choice label="Diet style" options={DIETS.map((d) => ({ value: d, label: d }))} value={draft.diet} onChange={set('diet')} />
          <Field label="Anything else about how you eat (optional)" value={draft.dietNote} onChangeText={set('dietNote')} placeholder="e.g. no pork, eat late" />
          <Field label="Allergies" value={draft.allergies} onChangeText={set('allergies')} placeholder="e.g. peanuts, shellfish" />
          <Field label="Foods you dislike" value={draft.dislikes} onChangeText={set('dislikes')} placeholder="e.g. mushrooms" />
        </Card>
      ) : null}

      {show('health') ? (
        <Card title="Health notes">
          <Text size="small" tone="dim">Raven checks these before it suggests any supplement.</Text>
          <Field label="Health conditions" value={draft.conditions} onChangeText={set('conditions')} placeholder="e.g. high blood pressure, pregnancy" multiline />
          <Field label="Medications" value={draft.medications} onChangeText={set('medications')} placeholder="e.g. blood thinners, SSRIs" multiline />
        </Card>
      ) : null}
    </>
  );
}

function Small({ label, placeholder, value, onChangeText, wide }: { label: string; placeholder: string; value: string; onChangeText: (t: string) => void; wide?: boolean }) {
  return (
    <Field accessibilityLabel={label} placeholder={placeholder} value={value} onChangeText={onChangeText} keyboardType="number-pad" maxLength={wide ? 4 : 2}
      style={{ width: wide ? 96 : 72, textAlign: 'center', paddingHorizontal: space.s }} />
  );
}
