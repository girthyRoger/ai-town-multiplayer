// The steps of a plan (town-w80.8), as they are told. The rules here work on plain data. What the town counts of them is in
// planCounts.ts; what is kept, and who is told what, in plans.ts and plansSaved.ts.
//
// A step is its character's own words, and the town never says which comes next, or that one is late.
import type { Counts, Holding, Step } from './planFields';

/** The most steps of one plan. */
export const MAX_STEPS = 12;
export const STEP_LENGTH = 200;
/** The most open steps told of a plan at a time, where a commitment is shown. */
const STEPS_SHOWN = 4;

/** How much a character has of what a step counts. */
export const hasOf = (holding: Pick<Holding, 'goods' | 'buildings'> | null | undefined, { of, what }: Counts) =>
  (of === 'goods' ? holding?.goods : holding?.buildings)?.find((h) => h.kind === what)?.count ?? 0;

// ---------------------------------------------------------------------------
// In words
// ---------------------------------------------------------------------------

/** As a player is told a step. `state`: how it stands, in words; `takers`: the names of those who have taken it. */
export type StepTold = { step: string; text: string; counted: boolean; done: boolean; state: string; takers: string[] };

function stateOf({ counts, have = 0, doneAt, closedWith }: Step, mine: boolean): string {
  if (closedWith !== undefined) return `closed: "${closedWith}"`;
  if (doneAt !== undefined) return 'done';
  if (!counts) return mine ? 'yours to close' : 'open';
  return counts.of === 'building' && counts.number === 1 ? 'not standing yet' : `${have} of ${counts.number}`;
}

export const stepsTold = (n: number, steps: Step[], mine = true): StepTold[] =>
  steps.map((s, i) => ({ step: `${n}.${i + 1}`, text: s.text, counted: !!s.counts, done: s.doneAt !== undefined, state: stateOf(s, mine), takers: s.takers.filter((t) => t.left === undefined).map((t) => t.name) }));

/** A step's own words in quotes; what the town counts, without. */
export const stepWords = ({ text, counts }: Pick<Step, 'text' | 'counts'>) => (counts ? text : `"${text}"`);

/** One line for each step, their states below each other: "5.1  40 logs   12 of 40   (Wren)". */
export function stepLines(steps: StepTold[]): string[] {
  const words = steps.map((s) => stepWords({ text: s.text, counts: s.counted ? { of: 'goods', what: '', number: 1 } : undefined }));
  const wide = Math.min(40, Math.max(0, ...words.map((w) => w.length)));
  return steps.map((s, i) => `${s.step.padEnd(5)}${words[i].padEnd(wide)}   ${s.state}${s.takers.length ? `   (${s.takers.join(', ')})` : ''}`);
}

export const doneOf = (steps: Pick<Step, 'doneAt'>[]) => ({ done: steps.filter((s) => s.doneAt !== undefined).length, of: steps.length });
export const doneText = ({ done, of }: { done: number; of: number }) => `${done} of ${of} ${of === 1 ? 'step' : 'steps'} done`;

/** The open steps of a plan as they are shown with a commitment: up to four, and how many more. */
export function openSteps(n: number, steps: Step[]): { steps: StepTold[]; lines: string[] } {
  const open = stepsTold(n, steps).filter((s) => !s.done);
  const shown = open.slice(0, STEPS_SHOWN);
  const more = open.length - shown.length;
  return { steps: shown, lines: [...stepLines(shown), ...(more ? [`and ${more} more open: town recall --open ${n}`] : [])] };
}
