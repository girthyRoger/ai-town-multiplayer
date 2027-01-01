// Dying (town-0jt.1): of the end of a condition that kills, or with no consciousness left (body.ts, `isDead`). What it takes from someone, what it
// leaves them, and what they are told of it.
import type { Point } from '../util/types';
import type { Actor } from './actor';
import { causeOf } from './body';
import type { Cause } from './cold';
import type { Town } from './command';
import { UsedTo, moodAfterDeath, stillUsedToText, usedTo } from './mood';
import { aThing, listNames } from './names';
import type { Stats } from './newcomer';
import { lying } from './putBy';
import type { Seat } from './seating';
import { Carrying, dropAll, dropBelt } from './stacks';
import { countOf } from './tally';
import { PutDown, putDownFood, putDownWork, standStill } from './work';

/** Who can die: an actor with what dying changes besides. */
type Mortal = Actor & Partial<Stats> & { id: string; seat?: Seat; activity?: unknown };

/**
 * Someone has died. `from`: where. `was`: what they were at. `dropped`: what they carried, and `lay`, what lay there of
 * it before. `coins`: how many they had. `seat`: the chair they were on. `used`: what they are used to still. `now`: when, on the wall clock.
 */
export type DeathHappened = {
  what: 'died';
  playerId: string;
  now: number;
  from: Pick<Actor, 'position' | 'inside'>;
  was: PutDown;
  dropped?: Carrying;
  lay: Map<string, number>;
  belt?: Array<{ kind: string; count: number; lay: Map<string, number> }>;
  coins: number;
  seat?: Seat;
  used?: UsedTo;
  of: Cause;
  /** In a hard winter: they do not come back in this chapter. */
  gone?: true;
};

/**
 * They die where they are, and are at `to` at once; undefined: there is no open ground in the town, and they stay.
 * `fresh`: what someone new to the town has now, which they have from now on.
 */
export function die({ world, canLie, now }: Pick<Town, 'world' | 'canLie' | 'now'>, who: Mortal, to: Point | undefined, fresh: Stats): DeathHappened {
  const { position, inside, seat, coins = 0 } = who;
  const of = causeOf(who.body ?? fresh.body);
  standStill(who);
  const eating = putDownFood(who);
  const { off, ...work } = putDownWork(who, { stacks: world.stacks, canLie }) ?? {};
  // Raw fish that came off the fire into their arms is dropped with the rest, so they don't carry it again.
  const was: PutDown = { ...(eating ? { eating } : {}), ...work, ...(off ? { off: { ...off, held: 0 } } : {}) };
  const lay = lying(world.stacks.values(), who.carrying?.kind ?? '');
  const dropped = dropAll(world.stacks, who, canLie(who));
  const lain = new Map((who.belt ?? []).map(({ kind }) => [kind, lying(world.stacks.values(), kind)]));
  const tools = dropBelt(world.stacks, who, canLie(who));
  const belt = [...lain].map(([kind, lay]) => ({ kind, count: countOf(tools, kind), lay })).filter(({ count }) => count);
  delete who.seat;
  delete who.sleep;
  delete who.commitment;
  delete who.activity;
  if (to) {
    who.position = to;
    delete who.inside;
  }
  who.coins = 0;
  who.body = fresh.body;
  delete who.collapsed;
  who.hunger = fresh.hunger;
  who.social = fresh.social;
  // An older CLI may not know of these.
  if (who.energy) who.energy = fresh.energy;
  if (who.mood) who.mood = moodAfterDeath(who.mood);
  delete who.warmth;
  return { what: 'died', playerId: who.id, now, of, from: { position, ...(inside ? { inside } : {}) }, was, ...(dropped ? { dropped } : {}), lay, ...(belt.length ? { belt } : {}), coins, ...(seat ? { seat } : {}), ...(who.mood ? { used: usedTo(who.mood) } : {}) };
}

/** What someone who died is told. `dropped`: the sentence of what they carried ("You dropped 3 wheat."); `tools`: those that were on their belt; `used`: what they are used to, for a CLI that knows of it. */
export function diedText({ coins, at, talking, of = 'hunger', gone }: { coins: number; at: Point; talking?: boolean; of?: Cause; gone?: boolean }, dropped?: string, tools: string[] = [], used?: UsedTo): string {
  return [
    { hunger: 'You starved to death.', cold: 'You froze to death.', both: 'You were starving and freezing, and you died.', wasting: 'You wasted away from eating no protein, and you died.', scurvy: 'You died of scurvy, from eating no vitamins.' }[of],
    ...(dropped ? [`${dropped.replace(/\.$/, '')} where you died.`] : []),
    ...(tools.length ? [`What was on your belt lies there${dropped ? ' too' : ''}: ${listNames(tools.map(aThing))}.`] : []),
    ...(coins ? [`The ${coins === 1 ? '1 coin you had is' : `${coins} coins you had are`} gone.`] : []),
    ...(talking ? ['The conversation you were in is over.'] : []),
    'Your memories, your store, what the town keeps for you and your debts are as they were.',
    gone
      ? 'Whoever dies in the hard winter is gone until the next chapter: you are out of the town, and can come back when that starts.'
      : `You are in the town again, at (${Math.round(at.x)}, ${Math.round(at.y)}). Your needs and your body are those of someone new to the town, and what you felt is behind you.`,
    ...(used && !gone ? [stillUsedToText(used)] : []),
  ].join(' ');
}
