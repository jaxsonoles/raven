import { describe, expect, it } from 'vitest';

import { arrivalNotice, type Arrival } from './gym';

const day = '2026-12-16';
const base: Arrival = { day, brief: { enabled: true, next: 'Push', trainedOn: '2026-12-14' }, seen: '2026-12-15', activeOn: null };

describe('arriving at the gym', () => {
  it('names the next session', () => {
    expect(arrivalNotice(base)).toEqual({ title: 'At the gym?', body: 'Next up: Push. Tap to log it.' });
  });
  it('still reminds with no program, or before the first sync', () => {
    expect(arrivalNotice({ ...base, brief: { enabled: true, next: null, trainedOn: null } })?.body).toBe('Tap to log your workout.');
    expect(arrivalNotice({ ...base, brief: null, seen: null })?.body).toBe('Tap to log your workout.');
  });
  it('reminds despite a workout left open on another day', () => {
    expect(arrivalNotice({ ...base, activeOn: '2026-12-14' })).not.toBeNull();
  });
  it('stays quiet when there is nothing to remind about', () => {
    expect(arrivalNotice({ ...base, seen: day })).toBeNull();
    expect(arrivalNotice({ ...base, activeOn: day })).toBeNull();
    expect(arrivalNotice({ ...base, brief: { enabled: true, next: 'Pull', trainedOn: day } })).toBeNull();
    expect(arrivalNotice({ ...base, brief: { enabled: false, next: 'Push', trainedOn: null } })).toBeNull();
  });
});
