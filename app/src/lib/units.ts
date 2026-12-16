/** The server stores metric. These convert at the screen edge. */
export type Units = 'us' | 'metric';
const LB = 0.45359237;

const trim = (n: number, places: number) => String(Number(n.toFixed(places)));

export const weightUnit = (u: Units) => (u === 'us' ? 'lb' : 'kg');
export const fromKg = (kg: number, u: Units) => (u === 'us' ? kg / LB : kg);
export const toKg = (v: number, u: Units) => (u === 'us' ? v * LB : v);

/** Bar weights: shown to the nearest half so 185 lb doesn't come back as 184.99. */
export const showLoad = (kg: number | null | undefined, u: Units) => (kg == null ? '' : trim(Math.round(fromKg(kg, u) * 2) / 2, 1));
export const showWeight = (kg: number, u: Units) => `${trim(fromKg(kg, u), 1)} ${weightUnit(u)}`;

/** Total lifted in a session, e.g. "11,909 lb". */
export const showVolume = (kg: number, u: Units) => `${Math.round(fromKg(kg, u)).toLocaleString('en-US')} ${weightUnit(u)}`;

export const distanceUnit = (u: Units) => (u === 'us' ? 'mi' : 'km');
export const fromMeters = (m: number, u: Units) => m / (u === 'us' ? 1609.344 : 1000);
export const toMeters = (v: number, u: Units) => v * (u === 'us' ? 1609.344 : 1000);

export function cmToFtIn(cm: number): { ft: number; inches: number } {
  const total = Math.round(cm / 2.54);
  return { ft: Math.floor(total / 12), inches: total % 12 };
}
export const ftInToCm = (ft: number, inches: number) => (ft * 12 + inches) * 2.54;

export function showHeight(cm: number, u: Units): string {
  if (u === 'metric') return `${Math.round(cm)} cm`;
  const { ft, inches } = cmToFtIn(cm);
  return `${ft}'${inches}"`;
}

/** Water: a glass is 8 fl oz or 250 ml. */
const ML_PER_OZ = 29.5735;
export const waterStep = (u: Units) => (u === 'us' ? Math.round(8 * ML_PER_OZ) : 250);
export const waterStepLabel = (u: Units) => (u === 'us' ? '8 oz' : '250 ml');
export const showWater = (ml: number, u: Units) => (u === 'us' ? `${Math.round(ml / ML_PER_OZ)} oz` : `${Math.round(ml)} ml`);

/** Reads what people type: "185", "185.5", "185,5". Anything else is null. */
export function parseNumber(text: string): number | null {
  const t = text.trim().replace(',', '.');
  if (!/^\d*\.?\d+$|^\d+\.$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/** Plates for one side of the bar, largest first, plus what can't be made exactly. */
export function platesPerSide(total: number, bar: number, u: Units): { plates: number[]; missing: number } {
  const sizes = u === 'us' ? [45, 35, 25, 10, 5, 2.5] : [25, 20, 15, 10, 5, 2.5, 1.25];
  let side = Math.max(0, (total - bar) / 2);
  const plates: number[] = [];
  for (const s of sizes) while (side >= s - 1e-6) { plates.push(s); side -= s; }
  return { plates, missing: Math.round(side * 2 * 100) / 100 };
}
