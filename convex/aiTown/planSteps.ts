// The steps of a plan (town-w80.8), as they are told. The rules here work on plain data; what is kept, and
// who is told what, is in plans.ts and plansSaved.ts.
//
// A step is its character's own words, and only they close it: the town tracks nothing against it, and never says which comes next,
// or that one is late.
import type { Step } from './planFields';

/** The most steps of one plan. */
export const MAX_STEPS = 12;
export const STEP_LENGTH = 200;
/** The most open steps told of a plan at a time, where a commitment is shown. */
const STEPS_SHOWN = 4;

// ---------------------------------------------------------------------------
// In words
// ---------------------------------------------------------------------------

/** The words of a character, in quotes that they can't end. */
export const quoted = (text: string) => `"${text.replace(/["“”]/g, "'")}"`;

/** As a player is told a step. `state`: how it stands, in words; `takers`: the names of those who have taken it. */
export type StepTold = { step: string; text: string; done: boolean; state: string; takers: string[] };

export const stepsTold = (n: number, steps: Step[]): StepTold[] =>
  steps.map((s, i) => ({ step: `${n}.${i + 1}`, text: s.text, done: s.doneAt !== undefined, state: s.closedWith === undefined ? 'open' : `closed: ${quoted(s.closedWith)}`, takers: s.takers.map((t) => t.name) }));

/** One line for each step: `5.1  "40 logs"   open   (Wren)`. `state`: with how each stands, those below each other. */
export function stepLines(steps: StepTold[], { state }: { state: boolean }): string[] {
  const wide = state ? Math.min(40, Math.max(0, ...steps.map((s) => quoted(s.text).length))) : 0;
  return steps.map((s) => [`${s.step.padEnd(5)}${quoted(s.text).padEnd(wide)}`, ...(state ? [s.state] : []), ...(s.takers.length ? [`(${s.takers.join(', ')})`] : [])].join('   '));
}

export const doneOf = (steps: Pick<Step, 'doneAt'>[]) => ({ done: steps.filter((s) => s.doneAt !== undefined).length, of: steps.length });
export const doneText = ({ done, of }: { done: number; of: number }) => `${done} of ${of} ${of === 1 ? 'step' : 'steps'} done`;

/** The open steps of a plan as they are shown with a commitment: up to four, and how many more. */
export function openSteps(n: number, steps: Step[]): { steps: StepTold[]; lines: string[] } {
  const open = stepsTold(n, steps).filter((s) => !s.done);
  const shown = open.slice(0, STEPS_SHOWN);
  const more = open.length - shown.length;
  return { steps: shown, lines: [...stepLines(shown, { state: false }), ...(more ? [`and ${more} more open: town recall --open ${n}`] : [])] };
}
