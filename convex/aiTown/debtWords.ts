// How a debt is said (epic town-g8u): what one is is in debt.ts, and what makes one and moves it on in debts.ts.
//
// Only days of the chapter are stored, logged and written on the board. How far off a debt's day is is worked out
// from the clock each time a player is shown it.

import { coinsText } from './chapter';
import type { BoardDebt, CantPay, Debt, DebtChange, DebtNews, DebtTerms, Payment } from './debt';
import { HANDS, outColdText } from './rest';
import { areSeveral, told, tooWorn, wordFor } from './stacks';
import { toolIs } from './toolWords';
import { isTool } from './tools';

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
export const owedText = ({ number, what, left, by, forJob: job }: Debt, today: number) => `${amountText(what, left)}${by === undefined || job ? forJob(number) : ''}${by === undefined ? '' : dayText(by, today)}`;

/** Which one, as the two are told of a change to it: "debt 4", "what is owed for job 12" */
const which = ({ number, by, forJob: job }: Pick<Debt, 'number' | 'by' | 'forJob'>) => (by === undefined || job ? `what is owed for job ${number}` : `debt ${number}`);
/** "5 flour by day 20", "6 coins, by no day", "nothing" */
const debtTerms = (what: string, { left, by }: DebtTerms) => (left ? `${amountText(what, left)}${by === undefined ? ', by no day' : ` by day ${by}`}` : 'nothing');
/** How either answers a change that is asked for, of a job or a debt. */
export const answerText = (number: number) => `To agree: town agree ${number}. To leave it as it is: town keep ${number}.`;
/** What it would be, beside what it is: both of a job or both of a debt. */
export const newAndNow = (then: string, now: string) => `New: ${then}. Now: ${now}.`;

/** One left unpaid as the chapter ended, to one of its two. */
const unpaidText = (mine: boolean, other: string, { number, what, left, by }: Pick<Debt, 'number' | 'what' | 'left' | 'by'>) =>
  `${mine ? `You owed ${other}` : `${other} owed you`} ${amountText(what, left)}${by === undefined ? forJob(number) : `, due day ${by}`}, unpaid at the chapter's end.`;

/** A debt to one of its two: "You owe Rosa 5 flour by day 20, in 7 days." `today`: absent once the chapter has ended. */
export function debtText(debt: Debt, character: string, today?: number): string {
  const { owes, owed } = debt;
  const mine = owes.character === character;
  if (today === undefined) return unpaidText(mine, (mine ? owed : owes).name, debt);
  const text = `${mine ? `You owe ${owed.name}` : `${owes.name} owes you`} ${owedText(debt, today)}.`;
  if (!debt.change) return text;
  const { from, ...to } = debt.change;
  const other = (mine ? owed : owes).name;
  const asked = debtTerms(debt.what, to);
  return `${text} ${(from === 'owes') === mine ? `You asked to change it to ${asked}, and ${other} has not agreed yet. To take that back: town keep ${debt.number}.` : `${other} asks to change it to ${asked}. ${answerText(debt.number)}`}`;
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
    case 'otherCollapsed':
      return `${outColdText(other, 'collapsed')} ${owed}`;
    case 'cantTake':
      return `${other} cannot take it now. ${owed}`;
    case 'youAsleep':
      return HANDS.asleep;
    case 'youFainted':
      return HANDS.fainted;
    case 'youCollapsed':
      return HANDS.collapsed;
    case 'youLift':
      return HANDS.lifting;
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
        return `${other} paid you ${amountText(what, count)} through the town.${then}${isTool(what) && !kept ? ` ${toolIs(what)}` : ''}`;
      }
      return `${other} paid you ${amountText(what, count)} of the ${owed} owed${by === undefined ? forJob(news.number) : day > by ? `, due day ${by}` : ` by day ${by}`}.${isTool(what) ? ` ${toolIs(what)}` : ''}`;
    }
    case 'overdue': {
      const { with: other, mine, what, count, by } = news;
      const many = areMany(what, count);
      return `The ${amountText(what, count)} ${mine ? `you owe ${other}` : `${other} owes you`} ${many ? 'were' : 'was'} due on day ${by}. ${many ? 'They are' : 'It is'} overdue.`;
    }
    case 'changeAsked':
      return `${news.with} asks to change ${which(news)}. ${newAndNow(debtTerms(news.what, news.to!), debtTerms(news.what, { left: news.count, by: news.by }))}${news.instead ? ' That is in place of what you asked for.' : ''} ${answerText(news.number)}`;
    case 'changed':
      return `${news.with} agreed to change ${which(news)}. ${news.mine ? `You now owe ${news.with}` : `${news.with} now owes you`} ${debtTerms(news.what, news.to!)}.`;
    case 'changeKept':
      return `${news.with} does not agree to change ${which(news)}. It stays as it is: ${debtTerms(news.what, { left: news.count, by: news.by })}.`;
    case 'changeWithdrawn':
      return `${news.with} no longer asks to change ${which(news)}. It stays as it is: ${debtTerms(news.what, { left: news.count, by: news.by })}.`;
    case 'letGo':
      return `${news.with} let go of ${which(news)}: ${news.mine ? 'you no longer owe them' : 'they no longer owe you'} the ${amountText(news.what, news.count)}.`;
    case 'unpaid':
      return unpaidText(news.mine, news.with, { ...news, left: news.count });
    case 'youPaid':
      return paidText(news, true);
    case 'notPaid':
      return `Your payment of ${amountText(news.what, news.count)} to ${news.with} was not made. ${cantPayText(news.why, news, news.count)}`;
  }
}

/** What one of the two did about a change to one, answered to them; `was`: as it was before, `other`: the name of the other. */
export function debtChangeText(how: DebtChange, debt: Debt, was: Debt, mine: boolean, other: string): string {
  const now = debtTerms(was.what, was);
  switch (how) {
    case 'changeAsked':
      return `You ask ${other} to change ${which(was)}. ${newAndNow(debtTerms(debt.what, debt.change!), now)} Nothing changes until they agree. To take it back: town keep ${debt.number}.`;
    case 'changed':
      return `You agreed to change ${which(was)}. ${mine ? `You now owe ${other}` : `${other} now owes you`} ${debtTerms(debt.what, debt)}.`;
    case 'changeKept':
      return `You do not agree to change ${which(was)}. It stays as it is: ${now}.`;
    case 'changeWithdrawn':
      return `You no longer ask to change ${which(was)}. It stays as it is: ${now}.`;
    case 'letGo':
      return `You let go of ${which(was)}: ${mine ? `you no longer owe ${other}` : `${other} no longer owes you`} the ${amountText(was.what, was.left)}.`;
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
    case 'letGo':
      return `${number}. ${owes} owed ${owed} ${still}, due day ${by}, and ${owed} let it go.`;
  }
}
