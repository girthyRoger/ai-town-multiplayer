// Health (town-0jt.1): a CLI player's meter from 100 (full) to 0, in the bands of the needs (needs.ts): weak at 50 or
// below, dying at 25 or below, and better again only at 60 and at 35. It is no need: nothing fills it, and it runs
// down only with hunger, and in a hard winter with the cold (cold.ts). It falls while they are starving or freezing, no faster for both,
// and comes back while their hunger is fine and they are warm, two town days either way from end to end, awake or asleep; else it stands still.
//
// Which it is goes by the band of hunger that is stored, and that the player is told: once starving they are so until
// their hunger is better (35), and once hungry until it is fine (60). So what they read and what happens agree.
//
// At 0 they die (`die`, the one place that does it). It is no leaving: they are in the town as the same player, at
// where an arrival is put, with the needs, health and mood of someone new to the town (newcomer.ts), nothing in their
// arms and no coins. What it ended, and who is told, follows in happenings.ts.
//
// Only a player whose CLI knows of health has it (contract 0.4.15), as with energy and mood.
import { Infer } from 'convex/values';
import type { Point } from '../util/types';
import type { Actor } from './actor';
import { DAY_MS } from './clock';
import { Cause, WarmthState, warmthState } from './cold';
import type { Town } from './command';
import { Hunger, HungerState, hungerState } from './hunger';
import { aThing, listNames } from './names';
import { UsedTo, moodAfterDeath, stillUsedToText, usedTo } from './mood';
import { Meter, fill, meterValidator, spend, storedLevel } from './needs';
import type { Stats } from './newcomer';
import { lying } from './putBy';
import type { Seat } from './seating';
import { Carrying, dropAll, dropBelt } from './stacks';
import { countOf } from './tally';
import { PutDown, putDownFood, putDownWork, standStill } from './work';

export const healthValidator = meterValidator;
export type Health = Infer<typeof healthValidator>;

export const HEALTH_WORDS = ['healthy', 'weak', 'dying'] as const;
export type HealthState = (typeof HEALTH_WORDS)[number];
export const healthState = (health: Meter): HealthState => HEALTH_WORDS[storedLevel(health)];

/** Game time from full to none while starving, and from none to full while hunger is fine. */
export const HEALTH_MS = 2 * DAY_MS;

const WAY: Record<HungerState, -1 | 0 | 1> = { fine: 1, hungry: 0, starving: -1, fainted: -1 };

const WAY_OF_WARMTH: Record<WarmthState, -1 | 0 | 1> = { warm: 1, cold: 0, freezing: -1 };

/** `dt` of game time passes for a meter, by the hunger they have now, and how warm they are. */
export function stepHealth(health: Health, hunger: Hunger, dt: number, warmth?: Meter) {
  const points = (dt * 100) / HEALTH_MS;
  const way = Math.min(WAY[hungerState(hunger)], WAY_OF_WARMTH[warmthState(warmth)]);
  if (way < 0) spend(health, points);
  else if (way > 0) fill(health, points);
}

/** What it falls of now, or did last. */
export function causeOf({ hunger, warmth }: { hunger?: Hunger; warmth?: Meter }): Cause {
  const freezing = warmthState(warmth) === 'freezing';
  return freezing && hunger && WAY[hungerState(hunger)] < 0 ? 'both' : freezing ? 'cold' : 'hunger';
}

/** Who can die: an actor with what dying changes besides. */
type Mortal = Actor & Partial<Stats> & { id: string; seat?: Seat; activity?: unknown };

/**
 * Someone has died. `from`: where. `was`: what they were at. `dropped`: what they carried, and `lay`, what lay there of
 * it before. `coins`: how many they had. `seat`: the chair they were on. `used`: what they are used to still. `now`: when, on the wall clock.
 */
export type HealthHappened = {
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
export function die({ world, canLie, now }: Pick<Town, 'world' | 'canLie' | 'now'>, who: Mortal, to: Point | undefined, fresh: Stats): HealthHappened {
  const { position, inside, seat, coins = 0 } = who;
  const of = causeOf(who as { hunger?: Hunger; warmth?: Meter });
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
  who.health = fresh.health;
  who.hunger = fresh.hunger;
  who.social = fresh.social;
  // An older CLI may not know of these.
  if (who.energy) who.energy = fresh.energy;
  if (who.mood) who.mood = moodAfterDeath(who.mood);
  delete who.warmth;
  return { what: 'died', playerId: who.id, now, of, from: { position, ...(inside ? { inside } : {}) }, was, ...(dropped ? { dropped } : {}), lay, ...(belt.length ? { belt } : {}), coins, ...(seat ? { seat } : {}), ...(who.mood ? { used: usedTo(who.mood) } : {}) };
}

/** A full meter. */
export const freshHealth = (): Health => ({ value: 100, level: 0 });

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

/** That their health is in another band now. */
export function healthText(state: HealthState, was: HealthState): string {
  if (state === 'healthy') return 'You are healthy again.';
  if (state === 'weak' && was === 'dying') return 'You are no longer dying. You are weak.';
  return `You are ${state}.`;
}

/** What someone who died is told. `dropped`: the sentence of what they carried ("You dropped 3 wheat."); `tools`: those that were on their belt; `used`: what they are used to, for a CLI that knows of it. */
export function diedText({ coins, at, talking, of = 'hunger', gone }: { coins: number; at: Point; talking?: boolean; of?: Cause; gone?: boolean }, dropped?: string, tools: string[] = [], used?: UsedTo): string {
  return [
    `${{ hunger: 'You starved', cold: 'You froze to death', both: 'You were starving and freezing' }[of]}: you had no health left, and you died.`,
    ...(dropped ? [`${dropped.replace(/\.$/, '')} where you died.`] : []),
    ...(tools.length ? [`What was on your belt lies there${dropped ? ' too' : ''}: ${listNames(tools.map(aThing))}.`] : []),
    ...(coins ? [`The ${coins === 1 ? '1 coin you had is' : `${coins} coins you had are`} gone.`] : []),
    ...(talking ? ['The conversation you were in is over.'] : []),
    'Your memories, your store, what the town keeps for you and your debts are as they were.',
    gone
      ? 'Whoever dies in the hard winter is gone until the next chapter: you are out of the town, and can come back when that starts.'
      : `You are in the town again, at (${Math.round(at.x)}, ${Math.round(at.y)}). Your needs and your health are those of someone new to the town, and what you felt is behind you.`,
    ...(used && !gone ? [stillUsedToText(used)] : []),
  ].join(' ');
}
