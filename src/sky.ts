// The light over the town through the day (town-4rn.11): one colour the whole town view is
// multiplied by. White changes nothing (full day); a warm colour is the low sun; blue is the night.
// Multiplying keeps the picture's own contrast, where a dark wash laid over it flattened it.
//
// SKY is the one table: each entry is a moment (how far through a time of day, 0 to 1) and the
// light then. Between two entries the light changes evenly, so nothing ever cuts: dusk starts in
// the evening, well before the clock says night, and dawn runs into the morning. To change the
// look or the timing, change the table; a new time of day in PHASES only needs entries here.
import { DAY_MS, PHASES, PhaseId, TimeOfDay, phaseStart } from '../convex/aiTown/clock';

const DAY = 0xffffff;
const GOLDEN = 0xffd9a6; // the low sun
const DUSK = 0xb48fb4; // the sun just gone: mauve
const NIGHT = 0x5a6cae; // moonlight: blue, and light enough to follow what happens
const DAWN = 0xf0b8a8; // first light: rose

export const SKY: readonly { phase: PhaseId; at: number; light: number }[] = [
  { phase: 'morning', at: 0, light: DAWN },
  { phase: 'morning', at: 0.2, light: DAY },
  { phase: 'evening', at: 0.35, light: DAY },
  { phase: 'evening', at: 0.75, light: GOLDEN },
  { phase: 'night', at: 0, light: DUSK },
  { phase: 'night', at: 0.15, light: NIGHT },
  { phase: 'night', at: 0.85, light: NIGHT },
];

type Rgb = [number, number, number];
export const toRgb = (c: number): Rgb => [(c >> 16) & 255, (c >> 8) & 255, c & 255];
export const fromRgb = ([r, g, b]: Rgb): number => (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b);
/** A colour part of the way from one to another. */
export const mix = (a: Rgb, b: Rgb, t: number): Rgb => [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * t) as Rgb;

// The table as moments of the day (0 to 1), in order.
const keys = SKY.map((k) => {
  const ms = PHASES.find((p) => p.id === k.phase)!.ms;
  return { at: (phaseStart(k.phase) + k.at * ms) / DAY_MS, light: toRgb(k.light) };
}).sort((a, b) => a.at - b.at);

/** The light at a time of day: the colour the town is multiplied by. */
export function skyLight(t: Pick<TimeOfDay, 'dayProgress'>): number {
  const at = ((t.dayProgress % 1) + 1) % 1;
  // The entry before this moment and the one after, going round midnight.
  let next = keys.findIndex((k) => k.at > at);
  if (next === -1) next = 0;
  const a = keys[(next + keys.length - 1) % keys.length];
  const b = keys[next];
  const span = (b.at - a.at + 1) % 1 || 1;
  const into = (at - a.at + 1) % 1;
  return fromRgb(mix(a.light, b.light, into / span));
}
