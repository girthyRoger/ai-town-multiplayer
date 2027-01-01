// Salience (town-a4x.5) and habituation (town-a4x.6): how much each event matters to the player
// told it, as a score. Internal to the server: players are never shown a number.
//
// Two stages. When an event is recorded, base = intensity x relevance x proximity, from the world
// at that moment, is stored on each told player's row (playerEvents). When it is delivered (a
// player observes it), final = base x novelty, where novelty comes from the player's habituation
// memory, which delivery then updates. Every value is a tunable starting point; every score is
// kept, to tune against (tools/playtest-report).
//
// Shadow mode (milestone 4, town-a4x.15): scores are computed and kept, but nothing a player is
// told, or when, depends on them yet.

import { Infer, v } from 'convex/values';
import type { DatabaseReader, DatabaseWriter } from '../_generated/server';
import type { Doc, Id } from '../_generated/dataModel';
import { memoryKey } from '../playerMemory/core';
import { isWorse } from './body';
import { CRITICAL_WORDS, storedLevel } from './needs';
import { lowers, moodFell } from './mood';
import { Commitment } from './commitment';
import { foodSeen } from './foods';
import type { EventData } from './eventLog';
import { termsText } from './trades';
import { TOWN_VOICE } from './names';
import { distance } from '../util/geometry';
import { WORKS } from './works';

// ---------------------------------------------------------------------------
// Factors
// ---------------------------------------------------------------------------

const WORK_ENDS = Object.values(WORKS).map(({ ended }) => ended);
/** Kinds that are an activity's end or a guaranteed break-through: intensity 1, never habituate. */
const ALWAYS = new Set([
  'accepted',
  'talking',
  'ended',
  'arrived',
  'notThere',
  'stopped',
  'stoppedEating',
  // Work ending (works.ts), and a meal (town-ryd.6, town-8lk.4).
  ...WORK_ENDS,
  'ateBread',
  'ateCookedFish',
  'ateFood',
  'woke',
  'waitEnded',
  'fainted',
  'removed',
  // Rest (town-4rn.3): falling asleep where you stand, and waking by yourself.
  'fellAsleep',
  'wokeUp',
  // Dying (town-0jt.1), collapsing and coming round (body.ts), and being picked up or put down.
  'died',
  'collapsed',
  'cameRound',
  'lifted',
  'fed',
  // Groups (town-a4x.8): the newcomer is in (their own joinEnded is below).
  'admitted',
]);

/** Intensity by event kind (town-a4x.5 notes). */
export const INTENSITY: Record<string, number> = {
  message: 0.9,
  invited: 0.8,
  // An offer to trade, and how mine or theirs ended (town-3fb.5): as an invite, over any commitment but sleep.
  tradeOffer: 0.8,
  tradeDone: 0.8,
  tradeOver: 0.8,
  // What happens to a debt of mine (epic town-g8u), as a trade; that a payment went otherwise always gets through.
  debt: 0.8,
  // Or to what someone lets me do with what is theirs (town-g8u.20).
  allowed: 0.8,
  // Or to a job of mine (town-g8u.22).
  job: 0.8,
  joined: 0.8,
  joining: 0.8,
  partnerLeft: 0.7,
  memberLeft: 0.7,
  // Someone's way into your group ended (declined, stopped, not welcomed): news, not an end.
  joinEnded: 0.6,
  quiet: 0.7,
  overheard: 0.6,
  hunger: 0.5,
  social: 0.5,
  energy: 0.5,
  warmth: 0.5,
  // Mood going down (town-eno.1); going up wakes nobody (intensityOf).
  mood: 0.5,
  // A feeling that lowers it starting (town-eno.5); one that lifts it wakes nobody either.
  feeling: 0.5,
  // What I carried has spoiled (town-ryd.6).
  spoiled: 0.5,
  // A fish I caught (town-8lk.1): over the shield of fishing, and of a talk, which fishing goes on through, so that it wakes me.
  caught: 0.7,
  // I was moved, as a tree grew back where I was (town-8lk.2).
  treeGrew: 0.5,
  // Or as something was put up there, or the building I was in taken down (town-beo).
  movedAside: 0.5,
  // Or something of mine was taken down, or was in what was.
  takenDown: 0.5,
  // What I was paid while I was away (takings.ts); while I am there, see `intensityOf`.
  takings: 0.5,
  // Crops of mine withered (withered.ts).
  withered: 0.5,
  // My building stands, or one I worked on; or what I built was left too long (town-beo.4, town-b4k.11).
  built: 0.8,
  lapsed: 0.5,
  // My notice comes down soon (town-7wv).
  noticeEnding: 0.5,
  // Something came of a plan of mine, or of one that I took a step of (town-w80.8).
  plan: 0.5,
  // My tool is nearly worn out, or broke (town-p59): over the shield of work, which is what I am at.
  toolWorn: 0.5,
  toolBroke: 0.5,
  // Or what I had in my store (town-3fb.4).
  storeSpoiled: 0.5,
  // Or what the town kept for me (town-g8u.3).
  keptSpoiled: 0.5,
  // The time of day changing (town-4rn.1): noticed when doing little, never while eating or talking.
  timeOfDay: 0.25,
  // The visiting merchant (town-3fb.18), and a treat that somebody shared with me; what I poured or gave myself wakes nobody.
  merchant: 0.5,
  treat: 0.7,
  merchantPlays: 0.3,
  // The chapter's last day has come (town-3fb.1); its start and end always get through (chapterTurns).
  chapter: 0.5,
  inView: 0.4,
  thingChanged: 0.4,
  activityChanged: 0.3,
  // Something of use coming into view (town-ntj): over the shield of walking, not of work, a meal or a talk; and once
  // worn down, under that of walking until it has been out of mind for some minutes.
  seen: 0.3,
  // Someone in view going through a door (town-4rn.4).
  door: 0.4,
  // Your own game of draughts always gets through (town-7lw.2); one in view starting or ending.
  draughts: 1,
  // Someone in view died (town-0jt.1): as loud as anything seen can be, so whoever waits or walks in sight of it is told.
  deathSeen: 1,
  // So that whoever could help is told.
  collapseSeen: 1,
  draughtsNews: 0.4,
  talkingNearby: 0.3,
  outOfView: 0.1,
};
/** The town's own messages in your conversation (the nudge, the ending notice). */
const TOWN_CUE = 0.7;

/** Proximity by Hall's zones in cells (town-a4x.7): personal, social, public, seen only. */
export function proximityAt(d: number): number {
  if (d < 2) return 1;
  if (d < 5) return 0.8;
  if (d < 9) return 0.5;
  if (d <= 12) return 0.25;
  return 0;
}

/** A need band that is critical (starving, very lonely) is a guaranteed break-through, and so are weak and dying (town-0jt.1). */
const critical = (data: EventData) =>
  (data.kind === 'health' && data.state !== 'healthy') ||
  (data.kind === 'condition' && isWorse(data) && data.stage! >= 1) ||
  (data.kind === 'warmth' && (data.state === 'freezing' || data.was === 'warm')) ||
  data.kind === 'winterNews' ||
  (data.kind === 'hunger' || data.kind === 'social' || data.kind === 'energy') && CRITICAL_WORDS.has(data.state);

/** A chapter beginning or ending, or told of on coming in, wakes whoever is told (town-3fb.1, town-3fb.7). */
const chapterTurns = (data: EventData) => data.kind === 'chapter' && data.what !== 'lastDay';

/** That a payment, or any command they were answered is done, was not, or not as answered, wakes who sent it (town-g8u.2, town-gko.5). */
const wentOtherwise = (data: EventData) => data.kind === 'notDone' || (data.kind === 'debt' && (data.news === 'notPaid' || data.news === 'youPaid'));

/** A newcomer's own way into a group ending (town-a4x.8): the end of what they were doing. */
const ownJoinEnded = (data: EventData) => data.kind === 'joinEnded' && !!data.self;

export function intensityOf(data: EventData): number {
  if (ALWAYS.has(data.kind) || critical(data) || ownJoinEnded(data) || chapterTurns(data) || wentOtherwise(data)) return 1;
  if (data.kind === 'message' && data.author === TOWN_VOICE) return TOWN_CUE;
  if (data.kind === 'mood' && !moodFell(data.was, data.state)) return 0;
  // Warm again wakes whoever does little, as they may be waiting for it; only less cold wakes nobody.
  if (data.kind === 'warmth' && data.state !== 'warm') return 0;
  if ((data.kind === 'condition' && !isWorse(data)) || data.kind === 'health' || data.kind === 'usedTo' || data.kind === 'practice') return 0;
  if (data.kind === 'treat' && (data.what === 'gave' || (data.what === 'tea' && !data.by))) return 0;
  // It is told with whatever comes next, all of it together.
  if (data.kind === 'takings' && data.there) return 0;
  // Nothing on the board is named for the first time (town-7wv): it is told with what comes next.
  if (data.kind === 'seen' && data.board && !data.board.fresh.length) return 0;
  if (data.kind === 'feeling' && (data.noWorse || !lowers(data.feeling))) return 0;
  return INTENSITY[data.kind] ?? 0.3;
}

/** The player an event is about, other than the viewer (for familiarity). */
function othersIn(data: EventData, viewer: string): string[] {
  const d = data as Record<string, any>;
  switch (data.kind) {
    case 'invited':
      return [data.inviter];
    case 'message':
    case 'overheard':
      return data.author === TOWN_VOICE ? [] : [data.author];
    case 'partnerLeft':
    case 'memberLeft':
      return [data.leaver];
    case 'joining':
    case 'joined':
    case 'admitted':
    case 'joinEnded':
      return data.joiner === viewer ? [] : [data.joiner];
    case 'inView':
    case 'outOfView':
    case 'activityChanged':
      return [data.other];
    case 'talkingNearby':
    case 'draughtsNews':
      return data.members;
    default:
      return ['inviter', 'invitee', 'other', 'author'].map((f) => d[f]).filter((p) => typeof p === 'string' && p !== viewer);
  }
}

/** Kinds about the player themselves or their own conversation: relevance and proximity 1. */
const OWN = new Set([
  'invited',
  'accepted',
  'talking',
  'quiet',
  'message',
  'partnerLeft',
  'ended',
  'removed',
  'hunger',
  'fainted',
  'woke',
  'waitEnded',
  'social',
  'energy',
  'health',
  'condition',
  'collapsed',
  'cameRound',
  'lifted',
  'fed',
  'warmth',
  'winterNews',
  'died',
  'mood',
  'usedTo',
  'practice',
  'feeling',
  'fellAsleep',
  'wokeUp',
  'timeOfDay',
  'chapter',
  'merchant',
  'merchantPlays',
  'treat',
  'stoppedEating',
  ...WORK_ENDS,
  'ateBread',
  'caught',
  'ateCookedFish',
  'ateFood',
  'treeGrew',
  'movedAside',
  'takenDown',
  'takings',
  'withered',
  'built',
  'lapsed',
  'noticeEnding',
  'plan',
  'toolWorn',
  'toolBroke',
  'spoiled',
  'storeSpoiled',
  'tradeOffer',
  'tradeDone',
  'tradeOver',
  'debt',
  'allowed',
  'putAway',
  'job',
  'keptSpoiled',
  'notDone',
  'arrived',
  'notThere',
  'stopped',
  'joining',
  'joined',
  'memberLeft',
  'joinEnded',
  'draughts',
  // What I come to see as I move (town-ntj): as much news at the edge of my sight as beside me.
  'seen',
]);

/** The viewer as the scores need them: where they are, their needs and what they are doing. */
export type Viewer = {
  id: string;
  position: { x: number; y: number };
  hunger?: { value: number; level?: number };
  social?: { value: number; level?: number };
  commitment?: Commitment;
};

export type BaseScore = { base: number; intensity: number; relevance: number; proximity: number };

/**
 * Stage 1: intensity x relevance x proximity for one viewer. `familiarity(otherId)`: how well the
 * viewer knows that player, 0 to 1. `positions`: where players are now, for proximity.
 */
export function baseScore(
  data: EventData,
  viewer: Viewer,
  familiarity: (otherId: string) => number,
  positionOf: (playerId: string) => { x: number; y: number } | undefined,
): BaseScore {
  const intensity = intensityOf(data);
  const d = data as Record<string, any>;
  let relevance: number;
  let proximity: number;
  if (data.kind === 'invited') {
    // Addressed to you, but from where the inviter stands: 0.64 from 2 to 4 cells (town-a4x.4).
    relevance = 1;
    const at = positionOf(data.inviter);
    proximity = at ? proximityAt(distance(viewer.position, at)) : 0.25;
  } else if (OWN.has(data.kind)) {
    relevance = 1;
    proximity = 1;
  } else {
    // Where it is: told distances for perception, else the other player's position.
    const cells =
      typeof d.cells === 'number'
        ? d.cells
        : typeof d.distance === 'number'
          ? d.distance
          : (() => {
              const at = othersIn(data, viewer.id).map(positionOf).find(Boolean);
              return at ? distance(viewer.position, at) : Infinity;
            })();
    proximity = data.kind === 'outOfView' ? 0 : proximityAt(cells);
    // A death in view matters to whoever sees it, however little they know who died.
    const sources = [data.kind === 'deathSeen' ? 1 : 0.3];
    const others = othersIn(data, viewer.id);
    // Your current activity's target: the person you wait for, the bush you wait on.
    const c = viewer.commitment;
    if (c?.kind === 'wait' && c.condition) {
      const cond = c.condition as Record<string, any>;
      if (cond.kind === 'free' && others.includes(cond.playerId)) sources.push(0.9);
      if (cond.kind === 'berries' && d.thingId === cond.thingId) sources.push(0.9);
      if (cond.kind === 'wheat' && d.change === 'ripe' && (d.crop ?? 'wheat') === 'wheat') sources.push(0.9);
      if (cond.kind === 'someone' && data.kind === 'inView') sources.push(0.9);
    }
    // A need in a worse band: food when hungry, company when lonely.
    const hunger = viewer.hunger ? storedLevel(viewer.hunger) : 0;
    const social = viewer.social ? storedLevel(viewer.social) : 0;
    // A ripe crop is not food yet.
    const food = (data.kind === 'thingChanged' && data.change !== 'ripe') || (data.kind === 'activityChanged' && (data.activity === 'eating' || foodSeen(data.activity)));
    if (hunger > 0 && food) sources.push(hunger >= 2 ? 0.9 : 0.7);
    const company =
      data.kind === 'inView' ||
      data.kind === 'talkingNearby' ||
      data.kind === 'overheard' ||
      (data.kind === 'activityChanged' && data.was === 'talking');
    if (social > 0 && company) sources.push(social >= 2 ? 0.9 : 0.7);
    for (const other of others) sources.push(familiarity(other));
    relevance = Math.max(...sources);
  }
  return { base: intensity * relevance * proximity, intensity, relevance, proximity };
}

// ---------------------------------------------------------------------------
// Habituation
// ---------------------------------------------------------------------------

/** Each delivery halves a stimulus's novelty, down to this floor. */
export const NOVELTY_DECREMENT = 0.5;
export const NOVELTY_FLOOR = 0.1;
const HOUR = 60 * 60_000;
/** Novelty recovers towards 1 on these half-lives: people and groups, then things and background. */
export const PEOPLE_HALF_LIFE = 3 * HOUR;
export const THINGS_HALF_LIFE = 10 * 60_000;

/**
 * What counts as the same stimulus (identity: kind and source) and its content, whose change makes
 * it new again; null: never habituates (needs, activity ends, break-throughs, the town's cues,
 * messages in your own conversation, whose text is always new).
 */
export function stimulusOf(data: EventData): { key: string; content: string; halfLife: number } | null {
  if (ALWAYS.has(data.kind) || OWN.has(data.kind) && data.kind !== 'seen' && data.kind !== 'invited' && data.kind !== 'tradeOffer' && data.kind !== 'partnerLeft') {
    return null;
  }
  switch (data.kind) {
    case 'invited':
      return { key: `invited:${data.inviter}`, content: '', halfLife: PEOPLE_HALF_LIFE };
    // The same offer again and again wears down; other terms are news.
    case 'tradeOffer':
      return { key: `tradeOffer:${data.other}`, content: termsText(data), halfLife: PEOPLE_HALF_LIFE };
    case 'partnerLeft':
      return { key: `partnerLeft:${data.conversationId}`, content: '', halfLife: PEOPLE_HALF_LIFE };
    case 'inView':
      return {
        key: `inView:${data.other}`,
        content: [data.status, data.withPlayer ?? (data.withSomeone ? 'someone' : ''), (data.movement as any)?.relative ?? (data.movement as any)?.kind ?? '', data.fainted ? 'fainted' : data.collapsed ? 'collapsed' : ''].join('|'),
        halfLife: PEOPLE_HALF_LIFE,
      };
    case 'outOfView':
      return { key: `outOfView:${data.other}`, content: '', halfLife: PEOPLE_HALF_LIFE };
    case 'door':
      return { key: `door:${data.other}`, content: `${data.way}|${data.seen}`, halfLife: PEOPLE_HALF_LIFE };
    case 'activityChanged':
      return { key: `activity:${data.other}`, content: `${data.activity}|${data.heading ?? ''}`, halfLife: PEOPLE_HALF_LIFE };
    case 'thingChanged':
      return { key: `thing:${data.thingId}`, content: data.change, halfLife: THINGS_HALF_LIFE };
    case 'seen':
      return { key: `seen:${data.thingId}`, content: data.board?.fresh.join() ?? '', halfLife: THINGS_HALF_LIFE };
    // Background talk wears down by conversation; a new member makes it new (town-a4x.6 notes).
    case 'overheard':
    case 'talkingNearby':
      return { key: `talk:${data.conversationId}`, content: [...data.members].sort().join(','), halfLife: THINGS_HALF_LIFE };
    default:
      return null;
  }
}

/** A stimulus's novelty now, from its last value, recovered on its half-life since `at`. */
export function recovered(novelty: number, at: number, now: number, halfLife: number) {
  return 1 - (1 - novelty) * Math.pow(0.5, Math.max(0, now - at) / halfLife);
}

/**
 * Stage 2, at delivery: each event's novelty from the player's habituation memory, in order (a
 * batch wears down within itself), and the memory updated. Returns novelty per event.
 */
export async function deliverNovelty(
  db: DatabaseWriter,
  player: string,
  events: EventData[],
  now: number,
): Promise<number[]> {
  return await noveltyFor(db, player, events, now, true);
}

/** The novelty events would have if delivered now, without touching the memory (a wake's decision). */
export async function peekNovelty(db: DatabaseReader, player: string, events: EventData[], now: number) {
  return await noveltyFor(db as DatabaseWriter, player, events, now, false);
}

async function noveltyFor(
  db: DatabaseWriter,
  player: string,
  events: EventData[],
  now: number,
  commit: boolean,
): Promise<number[]> {
  const rows = new Map<string, Doc<'habituation'> | null>();
  const out: number[] = [];
  for (const data of events) {
    const s = stimulusOf(data);
    if (!s) {
      out.push(1);
      continue;
    }
    if (!rows.has(s.key)) {
      rows.set(
        s.key,
        await db
          .query('habituation')
          .withIndex('stimulus', (q) => q.eq('player', player).eq('stimulus', s.key))
          .first(),
      );
    }
    const row = rows.get(s.key);
    let novelty = 1;
    if (row && row.content === s.content) novelty = recovered(row.novelty, row.at, now, s.halfLife);
    out.push(novelty);
    const next = { novelty: Math.max(NOVELTY_FLOOR, novelty * NOVELTY_DECREMENT), at: now, content: s.content };
    if (!commit) {
      rows.set(s.key, { ...(row ?? { player, stimulus: s.key }), ...next } as Doc<'habituation'>);
    } else if (row?._id) {
      await db.patch(row._id, next);
      rows.set(s.key, { ...row, ...next });
    } else {
      const id = await db.insert('habituation', { player, stimulus: s.key, ...next });
      rows.set(s.key, { _id: id, _creationTime: now, player, stimulus: s.key, ...next } as Doc<'habituation'>);
    }
  }
  return out;
}

/**
 * Wakes whatever the shield (town-a4x.4, a4x.9): an activity's end (always the player's own),
 * fainting, coming round, dying, being removed, a need reaching its critical band, and a chapter beginning
 * or ending, or running as they come in.
 */
export function guaranteed(data: EventData) {
  return ALWAYS.has(data.kind) || critical(data) || ownJoinEnded(data) || chapterTurns(data) || wentOtherwise(data);
}

/** The player's own activity ending, as opposed to a break-through. */
export function endsActivity(data: EventData) {
  return (ALWAYS.has(data.kind) && data.kind !== 'fainted' && data.kind !== 'fellAsleep' && data.kind !== 'died' && data.kind !== 'collapsed' && data.kind !== 'cameRound' && data.kind !== 'lifted' && data.kind !== 'fed' && data.kind !== 'removed') || ownJoinEnded(data) || (data.kind === 'draughts' && (data.what === 'over' || data.what === 'paused'));
}

// ---------------------------------------------------------------------------
// Familiarity (the stand-in for relationships)
// ---------------------------------------------------------------------------

/** A past conversation's weight; memories weigh (importance step + 1) / 5. */
export const CONVERSATION_WEIGHT = 0.15;
/** Each reason halves every 3 hours of the viewer's time in town since it was kept or recalled. */
export const FAMILIARITY_HALF_LIFE = 3 * HOUR;
/** Reasons kept per pair: the weakest now are dropped beyond this. */
const MAX_REASONS = 32;

export const familiarityReason = v.object({ ref: v.string(), weight: v.number(), clock: v.number() });
export type FamiliarityReason = Infer<typeof familiarityReason>;

/** 1 - product(1 - weight x recency): one strong reason is enough, many weak ones add up. */
export function familiarityOf(reasons: FamiliarityReason[], clock: number) {
  let missing = 1;
  for (const r of reasons) {
    missing *= 1 - r.weight * Math.pow(0.5, Math.max(0, clock - r.clock) / FAMILIARITY_HALF_LIFE);
  }
  return 1 - missing;
}

/** A character's time in town now, without starting or stopping its clock. */
export async function clockNow(db: DatabaseReader, player: string, now: number) {
  const clock = await db
    .query('townClocks')
    .withIndex('player', (q) => q.eq('player', player))
    .first();
  if (!clock) return 0;
  return clock.banked + (clock.since !== undefined ? Math.max(0, now - clock.since) : 0);
}

/** Note a reason `player` knows the person called `name` (a memory kept or recalled, a conversation). */
export async function noteFamiliar(
  db: DatabaseWriter,
  player: string,
  name: string,
  reason: FamiliarityReason,
) {
  const key = memoryKey(name);
  const row = await db
    .query('familiarity')
    .withIndex('pair', (q) => q.eq('player', player).eq('key', key))
    .first();
  const reasons = [...(row?.reasons ?? []).filter((r) => r.ref !== reason.ref), reason];
  if (reasons.length > MAX_REASONS) {
    const strength = (r: FamiliarityReason) => r.weight * Math.pow(0.5, Math.max(0, reason.clock - r.clock) / FAMILIARITY_HALF_LIFE);
    reasons.sort((a, b) => strength(b) - strength(a));
    reasons.length = MAX_REASONS;
  }
  if (row) await db.patch(row._id, { reasons });
  else await db.insert('familiarity', { player, key, reasons });
}

/** A memory's weight as a reason: its importance word, trivial 0.2 to vital 1. */
export function memoryWeight(importanceStep: number) {
  return (importanceStep + 1) / 5;
}

/**
 * Scores, for each CLI player told, the events of one save (stage 1): looks up familiarity once
 * per (viewer, other) and the viewer's clock once.
 */
export function scorer(
  db: DatabaseReader,
  worldId: Id<'worlds'>,
  world: { players: Array<Viewer & { human?: string }> },
  now: number,
) {
  const clocks = new Map<string, number>();
  const names = new Map<string, string | null>();
  const known = new Map<string, number>();
  const nameOf = async (playerId: string) => {
    if (!names.has(playerId)) {
      const d = await db
        .query('playerDescriptions')
        .withIndex('worldId', (q) => q.eq('worldId', worldId).eq('playerId', playerId))
        .first();
      names.set(playerId, d?.name ?? null);
    }
    return names.get(playerId)!;
  };
  return async (data: EventData, playerId: string, key: string): Promise<BaseScore | undefined> => {
    const viewer = world.players.find((p) => p.id === playerId);
    if (!viewer) return undefined;
    if (!clocks.has(key)) clocks.set(key, await clockNow(db, key, now));
    const fam = new Map<string, number>();
    for (const other of othersIn(data, playerId)) {
      const name = await nameOf(other);
      if (!name) continue;
      const k = `${key}|${memoryKey(name)}`;
      if (!known.has(k)) {
        const row = await db
          .query('familiarity')
          .withIndex('pair', (q) => q.eq('player', key).eq('key', memoryKey(name)))
          .first();
        known.set(k, row ? familiarityOf(row.reasons, clocks.get(key)!) : 0);
      }
      fam.set(other, known.get(k)!);
    }
    return baseScore(
      data,
      viewer,
      (other) => fam.get(other) ?? 0,
      (id) => world.players.find((p) => p.id === id)?.position,
    );
  };
}

/** A conversation that got as far as talking: each CLI member now knows each other member a little. */
export async function noteConversation(
  db: DatabaseWriter,
  worldId: Id<'worlds'>,
  conversation: { id: string; participants: string[]; reached?: string },
  players: Array<{ id: string; human?: string }>,
  now: number,
) {
  if (conversation.reached !== 'talking') return;
  for (const member of conversation.participants) {
    const human = players.find((p) => p.id === member)?.human;
    if (!human) continue;
    const clock = await clockNow(db, human, now);
    for (const other of conversation.participants) {
      if (other === member) continue;
      const d = await db
        .query('playerDescriptions')
        .withIndex('worldId', (q) => q.eq('worldId', worldId).eq('playerId', other))
        .first();
      if (d) await noteFamiliar(db, human, d.name, { ref: `conversation:${conversation.id}`, weight: CONVERSATION_WEIGHT, clock });
    }
  }
}

/** Someone came into view and the player was told: "here since" now (a mark, not novelty). */
export async function noteHere(db: DatabaseWriter, player: string, other: string, now: number) {
  const stimulus = `here:${other}`;
  const row = await db
    .query('habituation')
    .withIndex('stimulus', (q) => q.eq('player', player).eq('stimulus', stimulus))
    .first();
  if (row) await db.patch(row._id, { at: now });
  else await db.insert('habituation', { player, stimulus, content: '', novelty: 1, at: now });
}

/** An effect explanation is due when its kind comes into view after this long with none in view. */
export const EFFECT_GAP = 10 * 60_000;

/**
 * The kinds in view whose effect the player is due to be told (town-a4x.6): none of that kind
 * was in view at a delivery for EFFECT_GAP. Every kind in view is noted as seen now.
 */
export async function effectsDue(db: DatabaseWriter, player: string, kinds: string[], now: number) {
  const due: string[] = [];
  for (const kind of kinds) {
    const stimulus = `effect:${kind}`;
    const row = await db
      .query('habituation')
      .withIndex('stimulus', (q) => q.eq('player', player).eq('stimulus', stimulus))
      .first();
    if (!row || now - row.at > EFFECT_GAP) due.push(kind);
    if (row) await db.patch(row._id, { at: now });
    else await db.insert('habituation', { player, stimulus, content: '', novelty: 1, at: now });
  }
  return due;
}
