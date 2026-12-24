// What a debt is, as it is stored, and how it is said (epic town-g8u). What makes one and moves it on is in
// debts.ts; nothing here changes anything.
//
// A debt is of the chapter it was made in, and its days are days of that chapter: only those are stored, logged
// and written on the board. How far off its day is is worked out from the clock each time a player is shown it.

import { Infer, v } from 'convex/values';
import { coinsText } from './chapter';

// Who owes, or is owed: the character (a player's `human`), not the player of one visit; and their name as it was
// when the debt was made, for when they are away.
const partyValidator = v.object({ character: v.string(), name: v.string() });

/** What a debt is now. The last three are final; the moves between them are in debts.ts. */
export const debtStateValidator = v.union(
  v.literal('outstanding'),
  v.literal('overdue'),
  v.literal('paid'),
  v.literal('paidLate'),
  v.literal('unpaid'),
);
export type DebtState = Infer<typeof debtStateValidator>;

// `number`: of its own in the chapter, from 1. `count`: how much was owed; `left`: how much still is. `by` and
// `made`: days of the chapter. `offer`: the one it came from.
export const debtValidator = v.object({
  number: v.number(),
  owes: partyValidator,
  owed: partyValidator,
  what: v.string(),
  count: v.number(),
  left: v.number(),
  by: v.number(),
  made: v.number(),
  offer: v.string(),
  state: debtStateValidator,
});
export type Debt = Infer<typeof debtValidator>;

/** "5 flour", "10 coins" */
export const amountText = (what: string, count: number) => (what === 'coins' ? coinsText(count) : `${count} ${what}`);

const daysText = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;
/** Of a day of the chapter, today or later: "7 days from now", "today" */
export const fromNow = (day: number, today: number) => (day === today ? 'today' : `${daysText(day - today)} from now`);
/** The same in a status: "in 7 days" */
const inDays = (day: number, today: number) => (day === today ? 'today' : `in ${daysText(day - today)}`);

/** A debt to one of its two: "You owe Rosa 5 flour by day 20, in 7 days." */
export function debtText({ owes, owed, what, left, by }: Debt, character: string, today: number): string {
  const it = amountText(what, left);
  const who = owes.character === character ? `You owe ${owed.name} ${it}` : `${owes.name} owes you ${it}`;
  return `${who} by day ${by}, ${inDays(by, today)}.`;
}
