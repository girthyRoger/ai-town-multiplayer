// How a debt is said (epic town-g8u): what one is is in debt.ts, and what makes one and moves it on in debts.ts.
//
// Only days of the chapter are stored, logged and written on the board. How far off a debt's day is is worked out
// from the clock each time a player is shown it.

import { coinsText } from './chapter';
import type { BoardDebt, CantPay, Debt, DebtNews, Payment } from './debt';
import { HANDS, outColdText } from './rest';
import { areSeveral, told, tooWorn, wordFor } from './stacks';

/** "5 flour", "10 coins", "3 fresh bread" */
export const amountText = (what: string, count: number, looks?: string) => (what === 'coins' ? coinsText(count) : told({ kind: what, count }, looks));
const areMany = (what: string, count: number) => (what === 'coins' ? count !== 1 : areSeveral(what, count));

const daysText = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;
/** Of a day of the chapter, today or later: "7 days from now", "today" */
export const fromNow = (day: number, today: number) => (day === today ? 'today' : `${daysText(day - today)} from now`);
/** The same in a status: "in 7 days" */
const inDays = (day: number, today: number) => (day === today ? 'today' : `in ${daysText(day - today)}`);

const overdueBy = (by: number, today: number) => `, due day ${by}, ${daysText(today - by)} overdue`;
/** Of what is owed for a job, by no day (jobs.ts). */
const forJob = (number: number) => ` for job ${number}`;
const dayText = (by: number, today: number) => (today > by ? overdueBy(by, today) : ` by day ${by}, ${inDays(by, today)}`);
/** What is still owed on a debt, by when: "5 flour by day 20, in 7 days"; once that has passed: "5 flour, due day 20, 3 days overdue" */
export const owedText = ({ number, what, left, by }: Debt, today: number) => `${amountText(what, left)}${by === undefined ? forJob(number) : dayText(by, today)}`;

/** One left unpaid as the chapter ended, to one of its two. */
const unpaidText = (mine: boolean, other: string, { number, what, left, by }: Pick<Debt, 'number' | 'what' | 'left' | 'by'>) =>
  `${mine ? `You owed ${other}` : `${other} owed you`} ${amountText(what, left)}${by === undefined ? forJob(number) : `, due day ${by}`}, unpaid at the chapter's end.`;

/** A debt to one of its two: "You owe Rosa 5 flour by day 20, in 7 days." `today`: absent once the chapter has ended. */
export function debtText(debt: Debt, character: string, today?: number): string {
  const { owes, owed } = debt;
  const mine = owes.character === character;
  if (today === undefined) return unpaidText(mine, (mine ? owed : owes).name, debt);
  return `${owes.character === character ? `You owe ${owed.name}` : `${owes.name} owes you`} ${owedText(debt, today)}.`;
}

/** "5 flour is still owed", "10 coins are still owed" */
const stillOwed = (what: string, left: number) => `${amountText(what, left)} ${areMany(what, left) ? 'are' : 'is'} still owed`;

/** Of a debt some of which is still owed: "3 flour is still owed by day 20.", "3 flour is still owed, due day 20, 6 days overdue." */
const leftText = (what: string, left: number, by: number | undefined, today: number) => `${stillOwed(what, left)}${by === undefined ? '' : today > by ? overdueBy(by, today) : ` by day ${by}`}.`;

/**
 * To the one who paid: "You paid Rosa 5 flour. Nothing more is owed on it." `dated`: with the day, when that is news.
 */
export function paidText({ with: other, what, count, left, by, day, through, gone }: Payment, dated = false): string {
  const on = dated && by !== undefined && day > by ? ` on day ${day}, due day ${by}` : '';
  return [
    `You paid ${other} ${amountText(what, count)}${through ? ' through the town' : ''}${on}.`,
    ...(through && !gone && what !== 'coins' ? [`It is kept for ${other} at the board.`] : []),
    left ? leftText(what, left, by, day) : 'Nothing more is owed on it.',
  ].join(' ');
}

/** Why a payment can't be made, or was not, in words. `left`: what is still owed, if it is a debt of theirs. */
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
    case 'worn':
      return `Your ${wordFor(what, count)} ${areMany(what, count) ? 'are' : 'is'} ${tooWorn(what)}. ${owed}`;
    case 'apart':
      return `${other} is not within reach. ${owed}`;
    case 'otherAsleep':
      return `${outColdText(other, 'asleep')} ${owed}`;
    case 'otherFainted':
      return `${outColdText(other, 'fainted')} ${owed}`;
    case 'cantTake':
      return `${other} cannot take it now. ${owed}`;
    case 'youAsleep':
      return HANDS.asleep;
    case 'youFainted':
      return HANDS.fainted;
    case 'youLeft':
      return HANDS.noPlayer;
  }
}

export function debtToldText(news: DebtNews): string {
  switch (news.news) {
    case 'paid': {
      const { with: other, what, count, owed, by, day, through, kept, coins } = news;
      if (through) {
        const then = coins !== undefined ? ` You hold ${coinsText(coins)}.` : kept ? ' It is kept for you at the board.' : '';
        return `${other} paid you ${amountText(what, count)} through the town.${then}`;
      }
      return `${other} paid you ${amountText(what, count)} of the ${owed} owed${by === undefined ? forJob(news.number) : day > by ? `, due day ${by}` : ` by day ${by}`}.`;
    }
    case 'overdue': {
      const { with: other, mine, what, count, by } = news;
      const many = areMany(what, count);
      return `The ${amountText(what, count)} ${mine ? `you owe ${other}` : `${other} owes you`} ${many ? 'were' : 'was'} due on day ${by}. ${many ? 'They are' : 'It is'} overdue.`;
    }
    case 'unpaid':
      return unpaidText(news.mine, news.with, { ...news, left: news.count });
    case 'youPaid':
      return paidText(news, true);
    case 'notPaid':
      return `Your payment of ${amountText(news.what, news.count)} to ${news.with} was not made. ${cantPayText(news.why, news, news.count)}`;
  }
}

/** One on the board: "4. Bo owes Rosa 3 of 5 flour by day 20." */
export function boardDebtText({ number, owes, owed, what, count, left, by, state, paidOn }: BoardDebt): string {
  const still = `${left < count ? `${left} of ` : ''}${amountText(what, count)}`;
  switch (state) {
    case 'outstanding':
      return `${number}. ${owes} owes ${owed} ${still} by day ${by}.`;
    case 'overdue':
      return `${number}. ${owes} owes ${owed} ${still}, due day ${by}, overdue.`;
    case 'paid':
      return `${number}. ${owes} paid ${owed} ${amountText(what, count)}, due day ${by}.`;
    case 'paidLate':
      return `${number}. ${owes} paid ${owed} ${amountText(what, count)} on day ${paidOn}, due day ${by}.`;
    case 'unpaid':
      return `${number}. ${owes} owed ${owed} ${still}, due day ${by}, unpaid at the chapter's end.`;
  }
}
