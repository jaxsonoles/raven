import type { components } from './schema';

type S = components['schemas'];
export type Profile = Required<S['Profile']>;
export type Targets = S['Targets'];
export type TargetsOut = S['TargetsOut'];
export type FoodItem = S['FoodItem'];
export type Meal = S['Meal'];
export type MealIn = S['MealIn'];
export type Slot = MealIn['slot'];
export type ParsedMeal = S['ParsedMeal'];
export type MenuAdvice = S['MenuAdvice'];
export type MenuPick = S['MenuPick'];
export type SetIn = S['SetIn'];
export type Workout = S['Workout'];
export type WorkoutIn = S['WorkoutIn'];
export type WorkoutDraft = S['WorkoutDraft'];
export type ProgramDraft = S['ProgramDraft'];
export type ProgramIn = S['ProgramIn'];
export type PlannedWorkout = S['PlannedWorkout'];
export type PlannedExercise = S['PlannedExercise'];
export type ChatMessage = S['ChatMessage'];
export type Citation = S['Citation'];
export type SupplementPlan = S['SupplementPlanOut'];
export type Review = S['ReviewOut'];
export type Recommendation = S['Recommendation'];
export type FoodIdea = S['FoodIdea'];
export type NextMeal = S['NextMeal'];
export type Today = Omit<S['Today'], 'metrics' | 'eaten'> & { metrics: MetricRow[]; eaten: Macros };
export type StackItem = S['StackItem'];
export type StackIn = Partial<S['StackIn']>;
export type Reminders = S['Reminders'];
export type PlannedReminder = S['PlannedReminder'];
export type ShoppingPrefs = Required<S['ShoppingPrefs']>;
export type ShoppingList = S['ShoppingList'];
export type ShoppingItem = S['ShoppingItem'];
export type ShoppingItemIn = S['ShoppingItemIn'];
export type ShoppingMeal = S['ShoppingMeal'];
export type ShoppingOut = { prefs: ShoppingPrefs; list: ShoppingList | null };
export type Aisle = ShoppingItem['aisle'];

/** A row of daily_metrics: sleep, water, and later wearables. */
export type MetricRow = { date: string; source: string; metric: string; value: number; unit: string };
export type Memory = { id: number; text: string; created_at: string };

/** Rows from knowledge/structured/*.json. See SCHEMA.md there. */
export type Tracking = 'weight_reps' | 'reps' | 'bodyweight_reps' | 'time' | 'distance_time';
export type Exercise = {
  id: string; name: string; aliases: string[]; primary: string[]; secondary: string[]; equipment: string[];
  pattern: string; tracking: Tracking; unilateral: boolean; compound: boolean; level: string;
  cues: string[]; mistakes: string[]; alternatives: string[]; custom?: boolean;
};
export type ProgramExercise = { exercise_id: string; sets: number; rep_min: number; rep_max: number; rir: number | null; rest_sec: number; note?: string };
export type Program = {
  id: string; name: string; goals: string[]; level: string; days_per_week: number; minutes: number; equipment: string;
  summary: string; progression: string; deload: string; schedule: string; days: { name: string; exercises: ProgramExercise[] }[];
  doc: string; pmids: string[]; custom?: boolean;
};
export type Supplement = {
  id: string; name: string; category: string; tier: 1 | 2 | 3 | 4; evidence: 'Strong' | 'Moderate' | 'Limited' | 'Weak';
  summary: string; effect: string; dose: string; timing: string; best_for: string[]; take_if: string[]; avoid_if: string[];
  interactions: string[]; quality: string; monthly_cost_usd: number | null; doc: string; pmids: string[];
};
export type Food = {
  id: string; name: string; aliases: string[]; kcal: number; protein_g: number; carbs_g: number; fat_g: number; fiber_g: number;
  sodium_mg: number; portions: { label: string; grams: number }[]; group: string; visual_cue: string;
};
export type LibraryEntry = { slug: string; title: string; summary: string; category?: string; section?: string };
export type LibraryDoc = { slug: string; title: string; category: string; summary: string; last_reviewed: string; body: string };
export type ExerciseSession = { date: string; e1rm_kg: number; sets: Pick<SetIn, 'weight_kg' | 'reps' | 'rir' | 'seconds' | 'distance_m'>[] };
export type Progress = {
  weights: { date: string; kg: number; trend: number }[];
  weekly_change_kg: number | null;
  intake: ({ date: string } & Macros)[];
  tdee: number | null; tdee_ready: boolean; learning: string;
  muscle_sets: Record<string, number>;
  lifts: { exercise_id: string; name: string; points: { date: string; e1rm_kg: number }[] }[];
  workouts: number;
  metrics: MetricRow[];
};
export type Macros = { kcal: number; protein_g: number; carbs_g: number; fat_g: number; fiber_g: number };
export type Status = { brain: string; model: string; docs: number; supplements: number; exercises: number; programs: number; foods: number };
