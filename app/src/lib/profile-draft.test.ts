import { describe, expect, it } from 'vitest';

import type { Profile } from '../api/types';
import { birthDate, draftFromProfile, joinDiet, splitDiet, switchUnits, toProfile } from './profile-draft';
import { cmToFtIn, ftInToCm } from './units';

const base: Profile = {
  name: 'Sam', sex: 'male', birth_date: '1990-03-07', height_cm: 180.3, body_fat_pct: null, goal: 'recomp', pace: 'moderate', target_weight_kg: 80,
  activity: 'light', experience: 'beginner', days_per_week: 3, session_minutes: 60, equipment: 'gym', diet_style: 'High protein. No pork',
  allergies: '', dislikes: '', conditions: '', medications: '', units: 'us', onboarded: true,
};

describe('height', () => {
  it('round-trips feet and inches', () => {
    expect(cmToFtIn(180.3)).toEqual({ ft: 5, inches: 11 });
    expect(ftInToCm(5, 11)).toBeCloseTo(180.34, 1);
    expect(cmToFtIn(182.6)).toEqual({ ft: 6, inches: 0 });
  });
});

describe('diet', () => {
  it('splits and joins', () => {
    expect(splitDiet('High protein. No pork')).toEqual({ diet: 'High protein', note: 'No pork' });
    expect(splitDiet('Vegan')).toEqual({ diet: 'Vegan', note: '' });
    expect(splitDiet('Pescatarian')).toEqual({ diet: 'No specific diet', note: 'Pescatarian' });
    expect(joinDiet('No specific diet', 'Pescatarian')).toBe('Pescatarian');
    expect(joinDiet('Keto / low carb', ' ')).toBe('Keto / low carb');
    expect(joinDiet('Vegan', 'no soy')).toBe('Vegan. no soy');
  });
});

describe('birthDate', () => {
  it('accepts real dates in range', () => {
    expect(birthDate('1990', '3', '7', '2026-12-15')).toBe('1990-03-07');
  });
  it('rejects impossible dates and ages', () => {
    expect(birthDate('1990', '2', '30', '2026-12-15')).toBeNull();
    expect(birthDate('90', '2', '3', '2026-12-15')).toBeNull();
    expect(birthDate('2020', '1', '1', '2026-12-15')).toBeNull();
    expect(birthDate('', '', '', '2026-12-15')).toBeNull();
  });
});

describe('draft', () => {
  it('round-trips a profile', () => {
    const { profile } = toProfile(draftFromProfile(base), '2026-12-15');
    expect(profile).toMatchObject({ ...base, height_cm: expect.closeTo(180.3, 0) as number, target_weight_kg: 80 });
  });
  it('keeps the exact saved height when feet and inches are untouched', () => {
    expect(toProfile(draftFromProfile({ ...base, height_cm: 175 }), '2026-12-15').profile?.height_cm).toBe(175);
    expect(toProfile(draftFromProfile({ ...base, height_cm: 175.5, units: 'metric' }), '2026-12-15').profile?.height_cm).toBe(175.5);
    const taller = { ...draftFromProfile({ ...base, height_cm: 175 }), heightFt: '6', heightIn: '0' };
    expect(toProfile(taller, '2026-12-15').profile?.height_cm).toBe(182.9);
  });
  it('keeps meaning when units change', () => {
    const metric = switchUnits(draftFromProfile(base), 'metric');
    expect(metric.heightCm).toBe('180');
    expect(metric.targetWeight).toBe('80');
    const { profile } = toProfile(metric, '2026-12-15');
    expect(profile?.height_cm).toBe(180);
    expect(profile?.units).toBe('metric');
  });
  it('reports what to fix and never NaN', () => {
    const d = { ...draftFromProfile(base), heightFt: 'tall', bodyFat: '80', targetWeight: 'x' };
    const r = toProfile(d, '2026-12-15');
    expect(r.profile).toBeNull();
    expect(r.problems.map((p) => p.section)).toEqual(['basics', 'basics', 'goal']);
  });
  it('treats blank optional fields as null', () => {
    const { profile } = toProfile({ ...draftFromProfile(base), bodyFat: ' ', targetWeight: '' }, '2026-12-15');
    expect(profile?.body_fat_pct).toBeNull();
    expect(profile?.target_weight_kg).toBeNull();
  });
});
