// Wakes (town-a4x.9): when the server wakes a player who is observing, and what the wake carries.
//
// A player on contract 0.4 is woken when an event's final salience (base x novelty) beats the
// shield of what they are doing (town-a4x.4), at an invite unless they are in a conversation
// (town-a4x.18), when their activity ends, on a break-through
// (a critical need, fainting, coming round, removal), or when nothing has woken them for 10
// game-minutes (the heartbeat). A wake delivers everything pending; between wakes nothing is
// delivered, so events held below the shield arrive with the next wake and none is lost.
//
// What a wake carries is built here from structured events with templates and counts, never by
// a model: why (up to 3 events, the rest by kind and names), what was heard, and the last result.
// The CLI adds where the player is and what is around them from `look`.

import type { EventData, PlayerEvent } from './eventLog';
import { endsActivity, guaranteed, stimulusOf } from './salience';

/** No wake for this long gives a wake carrying only the snapshot. */
export const HEARTBEAT_MS = 10 * 60_000;
/** Events named in Why, past which only the board is; the rest are summarised by kind. */
export const WHY_LIMIT = 3;
/** Names listed per kind in the summary before "and N others". */
export const NAMES_LIMIT = 3;
/** Lines heard per speaker before "and N more lines". */
export const HEARD_PER_SPEAKER = 5;

// start: the player's first observe in this world, which tells them how things stand.
export type WakeReason = 'activityEnded' | 'breakThrough' | 'salient' | 'heartbeat' | 'backlog' | 'start';

export type Scored = { told: PlayerEvent; data: EventData; base: number; novelty: number };

/**
 * Whether to wake now, and why. `lastWake`: when the player was last woken (undefined: never).
 * `more`: more events are waiting than one read returns. `invites`: an invite wakes whatever its score (invitesWake).
 */
export function decideWake(opts: {
  items: Scored[];
  shield: number;
  invites?: boolean;
  lastWake: number | undefined;
  now: number;
  more?: boolean;
}): WakeReason[] {
  const reasons = new Set<WakeReason>();
  for (const i of opts.items) {
    if (endsActivity(i.data)) reasons.add('activityEnded');
    else if (guaranteed(i.data)) reasons.add('breakThrough');
    else if (i.base * i.novelty > opts.shield || (opts.invites && i.data.kind === 'invited')) reasons.add('salient');
  }
  if (opts.more) reasons.add('backlog');
  if (!reasons.size && opts.lastWake === undefined) reasons.add('start');
  // Out cold (fainted, asleep: an infinite shield), nothing wakes a player but the above: a
  // sleep is one unbroken wait (town-4rn.3).
  else if (!reasons.size && opts.shield !== Infinity && opts.now - opts.lastWake! >= HEARTBEAT_MS) reasons.add('heartbeat');
  return [...reasons];
}

/**
 * Whether an event could wake a player behind `shield`, whenever it is looked at: by the rules of `decideWake` with
 * the novelty at its most, 1 (it only ever takes away), and an invite taken as waking. What is not marked so can wake
 * nobody until their shield is lower, and that is a change of what they do, which is news of its own (news.ts).
 */
export function couldWake(data: EventData, base: number, shield: number) {
  return endsActivity(data) || guaranteed(data) || data.kind === 'invited' || base > shield;
}

const HEARD = new Set(['overheard', 'talkingNearby']);
const ENDS = (e: EventData) => endsActivity(e);

/** Who or what an event is about, as a name for summaries. */
function nameIn(e: PlayerEvent): string | undefined {
  const x = e as Record<string, any>;
  return x.with?.name ?? x.speaker?.name ?? x.thing ?? undefined;
}

export type WakeSummary = {
  reasons: WakeReason[];
  // Up to 3 events, the board when something is on it, the morning's pointer to it, and any invite that wakes (town-a4x.18), highest final salience first (the guaranteed ones first of all).
  why: PlayerEvent[];
  // The rest, by kind: up to 3 names of whom or what they are about, then a count. Neither, of what is the player's own.
  more: Array<{ kind: string; names: string[]; others: number }>;
  // Lines overheard, in order; beyond 5 from one speaker, a count.
  heard: Array<PlayerEvent | { speaker: string; moreLines: number }>;
  // Conversations heard but too far to make out (the latest of each).
  talking: PlayerEvent[];
  // The outcome of the player's own last activity, if one ended.
  last?: PlayerEvent;
};

/** What a wake carries, from the events it delivers (in order) and their scores. `invites`: as in decideWake; an invite is then named. */
export function summarise(reasons: WakeReason[], items: Scored[], invites = false): WakeSummary {
  // Several events from one source collapse to the latest (someone who started and stopped).
  const latest = new Map<string, Scored>();
  items.forEach((i, n) => {
    if (HEARD.has(i.data.kind)) return;
    const s = stimulusOf(i.data);
    latest.set(s ? s.key : `#${n}`, i);
  });
  const rank = (i: Scored) => (guaranteed(i.data) ? 2 : i.base * i.novelty);
  const ranked = [...latest.values()].sort((a, b) => rank(b) - rank(a) || a.told.seq - b.told.seq);
  // What is on the board is always told in words (town-7wv): by kind alone it would only have "come into view". So is the morning's pointer to the board (town-eno.38).
  const named = (i: Scored, n: number) => n < WHY_LIMIT || (invites && i.data.kind === 'invited') || (i.data.kind === 'seen' && !!i.data.board) || (i.data.kind === 'timeOfDay' && !!i.data.look);
  const why = ranked.filter(named).sort((a, b) => a.told.seq - b.told.seq);
  const byKind = new Map<string, { names: string[]; others: number }>();
  const counted = new Set<string>();
  for (const i of ranked.filter((i, n) => !named(i, n))) {
    const k = byKind.get(i.told.kind) ?? { names: [], others: 0 };
    // A game of draughts is about both who played it (town-7lw.2).
    const both = i.told.kind === 'draughtsNews' ? (i.told as any).members.map((m: { name: string }) => m.name) : undefined;
    for (const name of both ?? [nameIn(i.told)]) {
      // About nobody but the player themselves (their mood, their work): there is no other to count.
      if (!name) continue;
      // Told of twice, someone is named once; two things of a name are two.
      if ((both || i.told.with) && counted.has(`${i.told.kind}|${name}`)) continue;
      counted.add(`${i.told.kind}|${name}`);
      if (!k.names.includes(name) && k.names.length < NAMES_LIMIT) k.names.push(name);
      else k.others += 1;
    }
    byKind.set(i.told.kind, k);
  }
  const heard: WakeSummary['heard'] = [];
  const perSpeaker = new Map<string, number>();
  const extra = new Map<string, number>();
  const talking = new Map<string, PlayerEvent>();
  for (const i of items) {
    if (i.data.kind === 'talkingNearby') talking.set(i.data.conversationId, i.told);
    if (i.data.kind !== 'overheard') continue;
    const speaker = nameIn(i.told) ?? 'someone';
    const n = (perSpeaker.get(speaker) ?? 0) + 1;
    perSpeaker.set(speaker, n);
    if (n <= HEARD_PER_SPEAKER) heard.push(i.told);
    else extra.set(speaker, (extra.get(speaker) ?? 0) + 1);
  }
  for (const [speaker, moreLines] of extra) heard.push({ speaker, moreLines });
  const ends = items.filter((i) => ENDS(i.data));
  return {
    reasons,
    why: why.map((i) => i.told),
    more: [...byKind].map(([kind, k]) => ({ kind, ...k })),
    heard,
    talking: [...talking.values()],
    ...(ends.length ? { last: ends[ends.length - 1].told } : {}),
  };
}
