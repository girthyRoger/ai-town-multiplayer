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

const overdueBy = (by: number, today: number) => `, due day ${by}, ${daysText(today - by)} overdue`;
const dayText = (by: number, today: number) => (today > by ? overdueBy(by, today) : ` by day ${by}, ${inDays(by, today)}`);
/** What is still owed on a debt, by when: "5 flour by day 20, in 7 days"; once that has passed: "5 flour, due day 20, 3 days overdue" */
export const owedText = ({ what, left, by }: Debt, today: number) => `${amountText(what, left)}${dayText(by, today)}`;

/** One left unpaid as the chapter ended, to one of its two. */
const unpaidText = (mine: boolean, other: string, what: string, left: number, by: number) =>
  `${mine ? `You owed ${other}` : `${other} owed you`} ${amountText(what, left)}, due day ${by}, unpaid at the chapter's end.`;

/** A debt to one of its two: "You owe Rosa 5 flour by day 20, in 7 days." `today`: absent once the chapter has ended. */
export function debtText(debt: Debt, character: string, today?: number): string {
  const { owes, owed } = debt;
  const mine = owes.character === character;
  if (today === undefined) return unpaidText(mine, (mine ? owed : owes).name, debt.what, debt.left, debt.by);
  return `${owes.character === character ? `You owe ${owed.name}` : `${owes.name} owes you`} ${owedText(debt, today)}.`;
}

/** "5 flour is still owed", "10 coins are still owed" */
const stillOwed = (what: string, left: number) => `${amountText(what, left)} ${what === 'coins' && left !== 1 ? 'are' : 'is'} still owed`;

/** Of a debt some of which is still owed: "3 flour is still owed by day 20.", "3 flour is still owed, due day 20, 6 days overdue." */
const leftText = (what: string, left: number, by: number, today: number) => `${stillOwed(what, left)}${today > by ? overdueBy(by, today) : ` by day ${by}`}.`;

// A payment, as it was made. `with`: who the other is; `left`: what is still owed after it; `day`: the day of the
// chapter it was made on; `through`: the town, not into their hands.
const paymentFields = { number: v.number(), with: v.string(), what: v.string(), count: v.number(), by: v.number(), day: v.number(), through: v.optional(v.boolean()) };
const youPaidValidator = v.object({ news: v.literal('youPaid'), ...paymentFields, left: v.number() });
export type Payment = Omit<Infer<typeof youPaidValidator>, 'news'>;

/**
 * To the one who paid: "You paid Rosa 5 flour. Nothing more is owed on it." `dated`: with the day, when that is news.
 */
export function paidText({ with: other, what, count, left, by, day, through }: Payment, dated = false): string {
  const on = dated && day > by ? ` on day ${day}, due day ${by}` : '';
  return [
    `You paid ${other} ${amountText(what, count)}${through ? ' through the town' : ''}${on}.`,
    ...(through && what !== 'coins' ? [`It is kept for ${other} at the board.`] : []),
    left ? leftText(what, left, by, day) : 'Nothing more is owed on it.',
  ].join(' ');
}

/** Why a payment can't be made, or was not. `holding`: what the one who owes carries; `coins`: those they have. */
const cantPayValidator = v.object({
  reason: v.union(
    // Of the debt: no such one in the chapter; another's; one that is owed to them; nothing is owed on it any more;
    // more than is still owed; or the chapter has ended with it unpaid.
    v.literal('noDebt'),
    v.literal('notYours'),
    v.literal('owedToYou'),
    v.literal('settled'),
    v.literal('tooMany'),
    v.literal('unpaid'),
    // Of what the one who owes has.
    v.literal('lacks'),
    v.literal('stale'),
    // Of the other: not within reach, out cold beside them, or with arms that can't take it.
    v.literal('apart'),
    v.literal('otherAsleep'),
    v.literal('otherFainted'),
    v.literal('cantTake'),
    // Of themselves, by the time the engine came to it.
    v.literal('youAsleep'),
    v.literal('youFainted'),
    v.literal('youLeft'),
  ),
  // With `lacks`.
  holding: v.optional(v.object({ kind: v.string(), count: v.number() })),
  coins: v.optional(v.number()),
});
export type CantPay = Infer<typeof cantPayValidator>;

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
    case 'unpaid':
      return `Debt ${number} is unpaid at the chapter's end. Nothing can be paid on it.`;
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
// answered, and `notPaid`, when it was not made though they were answered that it was. Kept for one who is away
// until they come in (kept.ts).
export const debtToldValidator = v.union(
  v.object({ news: v.literal('paid'), ...paymentFields, owed: v.number() }),
  // To each of the two (`mine`: they owe it): its day has passed, or the chapter has ended, with `count` still owed.
  v.object({ news: v.union(v.literal('overdue'), v.literal('unpaid')), number: v.number(), with: v.string(), mine: v.boolean(), what: v.string(), count: v.number(), by: v.number() }),
  youPaidValidator,
  v.object({ news: v.literal('notPaid'), number: v.number(), with: v.string(), what: v.string(), count: v.number(), left: v.number(), why: cantPayValidator }),
);
export type DebtTold = Infer<typeof debtToldValidator>;
/** With what is added as it is told: whether goods paid through the town are still kept, and the coins held then. */
export type DebtNews = DebtTold & { kept?: boolean; coins?: number };

export function debtToldText(news: DebtNews): string {
  switch (news.news) {
    case 'paid': {
      const { with: other, what, count, owed, by, day, through, kept, coins } = news;
      if (through) {
        const then = coins !== undefined ? ` You hold ${coinsText(coins)}.` : kept ? ' It is kept for you at the board.' : '';
        return `${other} paid you ${amountText(what, count)} through the town.${then}`;
      }
      return `${other} paid you ${amountText(what, count)} of the ${owed} owed${day > by ? `, due day ${by}` : ` by day ${by}`}.`;
    }
    case 'overdue': {
      const { with: other, mine, what, count, by } = news;
      const many = what === 'coins' && count !== 1;
      return `The ${amountText(what, count)} ${mine ? `you owe ${other}` : `${other} owes you`} ${many ? 'were' : 'was'} due on day ${by}. ${many ? 'They are' : 'It is'} overdue.`;
    }
    case 'unpaid':
      return unpaidText(news.mine, news.with, news.what, news.count, news.by);
    case 'youPaid':
      return paidText(news, true);
    case 'notPaid':
      return `Your payment of ${amountText(news.what, news.count)} to ${news.with} was not made. ${cantPayText(news.why, news, news.count)}`;
  }
}
