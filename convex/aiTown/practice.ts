// The trade a character has (town-3fb.21): the kind of work they have spent the most time on lately, which goes half
// again as fast in their hands. In a chapter won by good days only, and after it until another starts (chapter.ts).
//
// Every kind of timed work belongs to a trade, by its row of WORKS (works.ts). A piece of work is counted once it is
// finished, at its usual time: neither a tool nor the trade itself makes it count for less (`practised`). It is kept by day,
// for the last seven that they were in the town, today with it. What their trade is follows from that as morning comes, and holds
// all day (`nextMorning`); for who was away then, as they come in on a later day. It is kept with their character as they
// leave, and a death does not touch it.
//
// Not to be mixed up with trades.ts, where two characters swap goods.
//
// The rules here work on plain data, as in belt.ts, so the engine and the player API decide alike.
import { Infer, v } from 'convex/values';
import type { Actor } from './actor';
import { toolSpeed } from './belt';
import { coldTakes } from './cold';
import { listNames } from './names';
import type { Job } from './tools';
import { Trade, WORKS, WorkKind } from './works';

const MINUTE = 60_000;
// Trial values (town-3fb.22).
/** How many times as fast the work of one's own trade goes. */
export const TRADE_SPEED = 1.5;
/** How many days in the town are looked back on, the least time at a trade in them to have it, and by how much another must lead to take over. */
export const PRACTICE = { days: 7, least: 30 * MINUTE, lead: 5 * MINUTE };

// How each is told: what they are quick at, and the work that it is.
const WORDS: Record<Trade, { at: string; work: string }> = {
  farmer: { at: 'farming', work: 'farm work' },
  fisher: { at: 'fishing', work: 'fishing' },
  woodcutter: { at: 'woodcutting', work: 'woodcutting' },
  smith: { at: 'smithing', work: 'smithing' },
  builder: { at: 'building', work: 'building work' },
  baker: { at: 'baking', work: 'baking' },
  cook: { at: 'cooking', work: 'cooking' },
};
export const TRADES = Object.keys(WORDS) as Trade[];

export const tradeValidator = v.union(v.literal('farmer'), v.literal('fisher'), v.literal('woodcutter'), v.literal('smith'), v.literal('builder'), v.literal('baker'), v.literal('cook'));
const ms = v.optional(v.number());
const eachTrade = { farmer: ms, fisher: ms, woodcutter: ms, smith: ms, builder: ms, baker: ms, cook: ms } satisfies Record<Trade, typeof ms>;
// `day`: the town's day that the last of `days` is; each has the usual time of the work finished in it, by trade.
export const practiceValidator = v.object({ day: v.number(), trade: v.optional(tradeValidator), days: v.array(v.object(eachTrade)) });
export type Practice = Infer<typeof practiceValidator>;

/** Nobody has a trade as a chapter begins, or as they first come in. */
export const newPractice = (day: number): Practice => ({ day, days: [{}] });

/** A piece of work of theirs is finished, that takes `ms` at its usual speed. */
export function practised({ days }: Practice, work: WorkKind, ms: number) {
  const today = days[days.length - 1];
  const { trade } = WORKS[work];
  today[trade] = (today[trade] ?? 0) + ms;
}

/** The trade that someone has by what they did in these days, who had `mine`. */
function tradeBy(days: Practice['days'], mine: Trade | undefined): Trade | undefined {
  const time = (trade: Trade) => days.reduce((sum, day) => sum + (day[trade] ?? 0), 0);
  const [most] = TRADES.filter((trade) => time(trade) >= PRACTICE.least).sort((a, b) => time(b) - time(a));
  const keeps = mine && time(mine) >= PRACTICE.least && time(most) < time(mine) + PRACTICE.lead;
  return keeps ? mine : most;
}

/** It is morning of the town's day `day`, or they come in on it: their trade is settled by the days before, and a new day begins. As it was, if they were there today already. */
export function nextMorning(practice: Practice, day: number): Practice {
  if (practice.day === day) return practice;
  const trade = tradeBy(practice.days.slice(-PRACTICE.days), practice.trade);
  return { day, ...(trade ? { trade } : {}), days: [...practice.days.slice(1 - PRACTICE.days), {}] };
}

/** How many times as fast someone does some work as with bare hands, no trade and no cold. `job`: what a tool that makes it faster is for. */
export const handSpeed = (who: Pick<Actor, 'belt' | 'practice' | 'warmth'>, work: WorkKind, job?: Job): number =>
  ((job ? toolSpeed(who, job) : 1) * (who.practice?.trade === WORKS[work].trade ? TRADE_SPEED : 1)) / coldTakes(who.warmth);

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

/** What a character is told of their own. */
export const tradeTold = ({ trade }: Pick<Practice, 'trade'>) => ({ name: trade ?? null, text: trade ? `Your trade: ${trade}.` : 'You have no trade yet.' });

/** As it changes. */
export function newTradeText({ trade, was }: { trade?: Trade; was?: Trade }): string {
  const lost = was && `You are out of practice at ${WORDS[was].at}, and no quicker at it than anyone else.`;
  const gained = trade && `You have become a quick hand at ${WORDS[trade].at}: ${WORDS[trade].work} now takes you two thirds of the time.`;
  return [lost, gained].filter(Boolean).join(' ');
}

/** Everyone's, as the board has them written up; `trade`: absent for who has none. */
export const boardTradeValidator = v.object({ name: v.string(), trade: v.optional(tradeValidator) });
export type BoardTrade = Infer<typeof boardTradeValidator>;
/** Who has each, of those that anyone has: "Farmer: Ada and Bo"; and last who has none. */
export function tradeLines(trades: BoardTrade[]): string[] {
  const having = (trade?: Trade) => listNames(trades.filter((t) => t.trade === trade).map(({ name }) => name));
  const had = TRADES.filter(having).map((trade) => `${trade[0].toUpperCase()}${trade.slice(1)}: ${having(trade)}`);
  if (!had.length) return ['Nobody has a trade yet.'];
  return [...had, ...(having() ? [`No trade: ${having()}`] : [])];
}
