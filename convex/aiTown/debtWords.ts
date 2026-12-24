// What a debt is, as it is stored, and how it is said (epic town-g8u). What makes one and moves it on is in
// debts.ts; nothing here changes anything.
//
// A debt is of the chapter it was made in, and its days are days of that chapter: only those are stored, logged
// and written on the board. How far off its day is is worked out from the clock each time a player is shown it.

import { Infer, v } from 'convex/values';
import { coinsText } from './chapter';
import { outColdText } from './rest';
import { told } from './stacks';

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
  // The day the last of it was paid; absent while anything is owed.
  paidOn: v.optional(v.number()),
});
export type Debt = Infer<typeof debtValidator>;

/** "5 flour", "10 coins" */
export const amountText = (what: string, count: number) => (what === 'coins' ? coinsText(count) : `${count} ${what}`);

const daysText = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;
/** Of a day of the chapter, today or later: "7 days from now", "today" */
export const fromNow = (day: number, today: number) => (day === today ? 'today' : `${daysText(day - today)} from now`);
/** The same in a status: "in 7 days" */
const inDays = (day: number, today: number) => (day === today ? 'today' : `in ${daysText(day - today)}`);

const dayText = (by: number, today: number) => ` by day ${by}, ${inDays(by, today)}`;
/** What is still owed on a debt, by when: "5 flour by day 20, in 7 days" */
export const owedText = ({ what, left, by }: Debt, today: number) => `${amountText(what, left)}${dayText(by, today)}`;

/** A debt to one of its two: "You owe Rosa 5 flour by day 20, in 7 days." */
export function debtText(debt: Debt, character: string, today: number): string {
  const { owes, owed } = debt;
  return `${owes.character === character ? `You owe ${owed.name}` : `${owes.name} owes you`} ${owedText(debt, today)}.`;
}

/** "5 flour is still owed", "10 coins are still owed" */
const stillOwed = (what: string, left: number) => `${amountText(what, left)} ${what === 'coins' && left !== 1 ? 'are' : 'is'} still owed`;

/** Of a debt some of which is still owed: "3 flour is still owed by day 20.", "3 flour is still owed, due day 20, 6 days overdue." */
const leftText = (what: string, left: number, by: number, today: number) => `${stillOwed(what, left)}${today > by ? `, due day ${by}, ${daysText(today - by)} overdue` : ` by day ${by}`}.`;

/** A payment, as it was made. `with`: who the other is; `left`: what is still owed after it; `day`: the day of the chapter it was made on. */
export type Payment = { number: number; with: string; what: string; count: number; left: number; by: number; day: number };

/** To the one who paid: "You paid Rosa 5 flour. Nothing more is owed on it." `dated`: with the day, when that is news. */
export function paidText({ with: other, what, count, left, by, day }: Payment, dated = false): string {
  const on = dated && day > by ? ` on day ${day}, due day ${by}` : '';
  return `You paid ${other} ${amountText(what, count)}${on}. ${left ? leftText(what, left, by, day) : 'Nothing more is owed on it.'}`;
}

/** Why a payment can't be made, or was not. `holding`: what the one who owes carries; `coins`: those they have. */
export type CantPay =
  // Of the debt: no such one in the chapter; another's; one that is owed to them; nothing is owed on it any more;
  // more than is still owed.
  | { reason: 'noDebt' | 'notYours' | 'owedToYou' | 'settled' | 'tooMany' }
  // Of what the one who owes has.
  | { reason: 'lacks'; holding?: { kind: string; count: number }; coins?: number }
  | { reason: 'stale' }
  // Of the other: not within reach, out cold beside them, or with arms that can't take it.
  | { reason: 'apart' | 'otherAsleep' | 'otherFainted' | 'cantTake' }
  // Of themselves, by the time the engine came to it.
  | { reason: 'youAsleep' | 'youFainted' | 'youLeft' };

/** The same in words. `left`: what is still owed, if it is a debt of theirs. */
export function cantPayText(cant: CantPay, { number, with: other, what, left }: { number: number; with: string; what: string; left: number }, count: number): string {
  const owed = `${stillOwed(what, left)}.`;
  switch (cant.reason) {
    case 'noDebt':
      return `There is no debt ${number}.`;
    case 'notYours':
      return `Debt ${number} is not yours.`;
    case 'owedToYou':
      return `Debt ${number} is owed to you.`;
    case 'settled':
      return `Nothing more is owed on debt ${number}.`;
    case 'tooMany':
      return `You can't pay ${amountText(what, count)}. ${owed.charAt(0).toUpperCase()}${owed.slice(1)}`;
    case 'lacks':
      if (what === 'coins') return `You have ${amountText(what, cant.coins ?? 0)}. ${owed}`;
      return `You carry ${cant.holding ? told(cant.holding) : `no ${what}`}. ${owed}`;
    case 'stale':
      return `Your ${what} is not fresh. ${owed}`;
    case 'apart':
      return `${other} is not within reach. ${owed}`;
    case 'otherAsleep':
      return `${outColdText(other, 'asleep')} ${owed}`;
    case 'otherFainted':
      return `${outColdText(other, 'fainted')} ${owed}`;
    case 'cantTake':
      return `${other} cannot take it now. ${owed}`;
    case 'youAsleep':
      return 'You were asleep.';
    case 'youFainted':
      return 'You had fainted.';
    case 'youLeft':
      return 'You had left the town.';
  }
}

// What one of the two is told of a debt as it happens (the event `debt`). `paid`: to whom it is owed, `owed` being
// what was still owed just before. To the one who owes: `youPaid`, when a payment went otherwise than they were
// answered, and `notPaid`, when it was not made though they were answered that it was.
export type DebtTold =
  | { news: 'paid'; number: number; with: string; what: string; count: number; owed: number; by: number; day: number }
  | ({ news: 'youPaid' } & Payment)
  | { news: 'notPaid'; number: number; with: string; what: string; count: number; left: number; why: CantPay };

export function debtToldText(news: DebtTold): string {
  switch (news.news) {
    case 'paid': {
      const { with: other, what, count, owed, by, day } = news;
      return `${other} paid you ${amountText(what, count)} of the ${owed} owed${day > by ? `, due day ${by}` : ` by day ${by}`}.`;
    }
    case 'youPaid':
      return paidText(news, true);
    case 'notPaid':
      return `Your payment of ${amountText(news.what, news.count)} to ${news.with} was not made. ${cantPayText(news.why, news, news.count)}`;
  }
}
