/** Starting a live workout from a plan, a past workout or nothing. Used by Today and Train. */
import * as Crypto from 'expo-crypto';
import { useRouter } from 'expo-router';

import { useQuery } from '@/api/client';
import type { Exercise, PlannedWorkout, Workout } from '@/api/types';
import { catalogInfo, counts, fromPlan, newWorkout, repeatWorkout, startActive, type ActiveWorkout } from '@/lib/active-workout';
import { today } from '@/lib/dates';
import { useUnits } from '@/lib/session';
import { attempt, confirm } from './kit';

const askReplace = (current: ActiveWorkout) => {
  const { done } = counts(current);
  return confirm('Replace the workout in progress?', `${current.name} has ${done} ticked ${done === 1 ? 'set' : 'sets'}. Starting a new one deletes them.`, 'Replace');
};

export function useStartWorkout() {
  const router = useRouter();
  const units = useUnits();
  const catalog = useQuery<Exercise[]>('/exercises');
  const stamp = () => ({ id: Crypto.randomUUID(), now: new Date(), date: today(), units });
  const go = (w: ActiveWorkout) => attempt(async () => {
    if (await startActive(w, askReplace)) router.push('/workout');
  });
  return {
    catalog,
    plan: (p: PlannedWorkout) => go(newWorkout(stamp(), p.name, p.exercises.map((x) => fromPlan(x, catalogInfo(x.exercise_id, catalog.data), units)), p)),
    repeat: (w: Workout) => go(repeatWorkout(stamp(), w, catalog.data)),
    empty: () => go(newWorkout(stamp(), 'Workout', [])),
  };
}
