/** The profile form keeps what the user typed as text. These turn it into a Profile and back. */
import type { Profile } from '@/api/types';
import { cmToFtIn, fromKg, ftInToCm, parseNumber, toKg, type Units } from './units';

export const DIETS = ['No specific diet', 'High protein', 'Mediterranean', 'Keto / low carb', 'Intermittent fasting', 'Vegetarian', 'Vegan', 'Paleo'] as const;
const NO_DIET = DIETS[0];

export type ProfileDraft = Omit<Profile, 'birth_date' | 'height_cm' | 'body_fat_pct' | 'target_weight_kg' | 'diet_style'> & {
  birthMonth: string; birthDay: string; birthYear: string;
  heightCm: string; heightFt: string; heightIn: string;
  bodyFat: string; targetWeight: string;
  diet: string; dietNote: string;
};
export type Section = 'basics' | 'goal' | 'training' | 'food' | 'health';
export type Problem = { section: Section; message: string };

const num = (n: number, places = 1) => String(Number(n.toFixed(places)));

/** "High protein. No pork" ⇄ chip "High protein" + note "No pork". Anything unknown is kept as the note. */
export function splitDiet(style: string): { diet: string; note: string } {
  const s = style.trim();
  for (const d of DIETS) {
    if (s === d) return { diet: d, note: '' };
    if (s.startsWith(`${d}. `)) return { diet: d, note: s.slice(d.length + 2).trim() };
  }
  return { diet: NO_DIET, note: s };
}
export function joinDiet(diet: string, note: string): string {
  const n = note.trim();
  if (!n) return diet;
  return diet === NO_DIET ? n : `${diet}. ${n}`;
}

export function draftFromProfile(p: Profile): ProfileDraft {
  const { birth_date, height_cm, body_fat_pct, target_weight_kg, diet_style, ...rest } = p;
  const [y = '', m = '', d = ''] = birth_date.split('-');
  const { ft, inches } = cmToFtIn(height_cm);
  const { diet, note } = splitDiet(diet_style);
  return {
    ...rest,
    birthYear: y, birthMonth: String(Number(m) || ''), birthDay: String(Number(d) || ''),
    heightCm: num(height_cm), heightFt: String(ft), heightIn: String(inches),
    bodyFat: body_fat_pct == null ? '' : num(body_fat_pct),
    targetWeight: target_weight_kg == null ? '' : num(fromKg(target_weight_kg, p.units)),
    diet, dietNote: note,
  };
}

/** Converts the typed height and target weight so they still mean the same thing in the new units. */
export function switchUnits(d: ProfileDraft, units: Units): ProfileDraft {
  if (units === d.units) return d;
  const next = { ...d, units };
  const cm = heightCm(d);
  if (cm !== null) {
    const { ft, inches } = cmToFtIn(cm);
    Object.assign(next, { heightCm: num(cm, 0), heightFt: String(ft), heightIn: String(inches) });
  }
  const w = parseNumber(d.targetWeight);
  if (w !== null) next.targetWeight = num(fromKg(toKg(w, d.units), units));
  return next;
}

function heightCm(d: ProfileDraft): number | null {
  if (d.units === 'metric') return parseNumber(d.heightCm);
  const ft = parseNumber(d.heightFt);
  const inches = d.heightIn.trim() ? parseNumber(d.heightIn) : 0;
  if (ft === null || inches === null) return null;
  // Feet and inches are coarser than the stored cm. If they still show the saved height, keep it exactly,
  // so saving an unchanged profile doesn't nudge the height and recalculate the targets.
  const saved = parseNumber(d.heightCm);
  if (saved !== null) {
    const shown = cmToFtIn(saved);
    if (shown.ft === ft && shown.inches === inches) return saved;
  }
  return ftInToCm(ft, inches);
}

/** A real calendar date, and an age between 13 and 100 on `today`. */
export function birthDate(year: string, month: string, day: string, today: string): string | null {
  const [y, m, d] = [year, month, day].map((t) => (/^\d+$/.test(t.trim()) ? Number(t) : NaN)) as [number, number, number];
  const date = new Date(y, m - 1, d);
  if (!(y >= 1000) || date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return null;
  const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const [ty, tm, td] = today.split('-').map(Number) as [number, number, number];
  const age = ty - y - (tm * 100 + td < m * 100 + d ? 1 : 0);
  return age >= 13 && age <= 100 ? iso : null;
}

/** Either a Profile ready to save, or what to fix first. */
export function toProfile(d: ProfileDraft, today: string): { profile: Profile; problems: [] } | { profile: null; problems: Problem[] } {
  const problems: Problem[] = [];
  const birth = birthDate(d.birthYear, d.birthMonth, d.birthDay, today);
  if (!birth) problems.push({ section: 'basics', message: 'Check your birth date (month, day and a four-digit year).' });
  const cm = heightCm(d);
  if (cm === null || cm < 120 || cm > 230) problems.push({ section: 'basics', message: d.units === 'us' ? 'Enter your height in feet and inches, between 4 ft and 7 ft 6 in.' : 'Enter your height in cm, between 120 and 230.' });
  const fat = d.bodyFat.trim() ? parseNumber(d.bodyFat) : null;
  if (d.bodyFat.trim() && (fat === null || fat < 3 || fat > 60)) problems.push({ section: 'basics', message: 'Body fat should be a number from 3 to 60, or left blank.' });
  const tw = d.targetWeight.trim() ? parseNumber(d.targetWeight) : null;
  const twKg = tw === null ? null : toKg(tw, d.units);
  if (d.targetWeight.trim() && (twKg === null || twKg < 35 || twKg > 300)) problems.push({ section: 'goal', message: 'Check your target weight, or leave it blank.' });
  if (problems.length || !birth || cm === null) return { profile: null, problems };

  const { birthMonth, birthDay, birthYear, heightCm: _c, heightFt, heightIn, bodyFat, targetWeight, diet, dietNote, ...rest } = d;
  return {
    profile: {
      ...rest, name: d.name.trim(), birth_date: birth, height_cm: Math.round(cm * 10) / 10,
      body_fat_pct: fat, target_weight_kg: twKg === null ? null : Math.round(twKg * 10) / 10,
      diet_style: joinDiet(diet, dietNote), allergies: d.allergies.trim(), dislikes: d.dislikes.trim(), conditions: d.conditions.trim(), medications: d.medications.trim(),
    },
    problems: [],
  };
}
