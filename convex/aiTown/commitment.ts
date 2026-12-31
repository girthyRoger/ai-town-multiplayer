// Commitment (town-a4x.4): what a CLI player is doing, always one thing, from what they last did.
// Walking, eating, inviting and waiting are commitments the player makes; talking and being
// fainted come from the conversation and the hunger meter. A commitment carries the player's
// reason (`--because`), shown back with it and cleared when it ends.
//
// A wait (`town wait until ...`, `town wait for a while`) ends when its condition is perceived,
// when the player does anything else, or when it runs its course; its end is told (and, with
// wakes, always wakes the player). Each activity has a shield: how strong news must be to get
// through to the player while they do it (town-a4x.4; used by wakes, town-a4x.9).
import { Infer, v } from 'convex/values';
import { SLEEP_SPOTS, SleepSpotId } from './rest';
import { Farming } from './farming';
import { DraughtsTable, gameOf } from './draughts';
import { SEATING_KINDS } from './seating';
import { Craft, workOf } from './crafting';
import { isFood } from './foods';
import { deriveConversationState, LiveConversationLike, partnerIn, sortConversations } from './conversationState';
import { WORK_KINDS, WorkKind, eachWork, goesOnTalking } from './works';

/** Longest reason a player can give with --because. */
export const MAX_BECAUSE = 120;
/** `town wait for a while`: game time. */
export const WAIT_A_WHILE_MS = 5 * 60_000;
/** A wait on a condition that never comes ends by itself after this much game time. */
export const WAIT_LONGEST_MS = 30 * 60_000;

export const waitConditionValidator = v.union(
  // Someone comes into view who wasn't in view when the wait started.
  v.object({ kind: v.literal('someone'), seen: v.array(v.string()) }),
  // That player is in view and free (not in a conversation, not fainted).
  v.object({ kind: v.literal('free'), playerId: v.string(), name: v.string() }),
  // That bush (the nearest bare one in view when the wait started) has berries again.
  v.object({ kind: v.literal('berries'), thingId: v.string() }),
  // Ripe wheat is in view (town-ryd.3): from an older CLI only, and no other crop can be waited for (town-3fb.12).
  v.object({ kind: v.literal('wheat') }),
  // That need gets worse than it was (hungry, lonely).
  v.object({ kind: v.literal('hungry') }),
  v.object({ kind: v.literal('lonely') }),
  v.object({ kind: v.literal('tired') }),
  // Nothing in particular: `town wait for a while`.
  v.object({ kind: v.literal('while') }),
);
export type WaitCondition = Infer<typeof waitConditionValidator>;

/** The commitment of each kind of work. */
export const WORK_COMMITMENTS = eachWork('commitment');

export const commitmentValidator = v.object({
  // join: on the way into a group, or waiting there to be welcomed (town-a4x.8).
  // sleep: asleep by choice (town-4rn.3); its label is where ("on the ground").
  // And one of each kind of work (works.ts).
  kind: v.union(
    v.literal('walk'),
    v.literal('eat'),
    v.literal('invite'),
    v.literal('wait'),
    v.literal('join'),
    v.literal('sleep'),
    ...Object.values(WORK_COMMITMENTS).map((work) => v.literal(work)),
  ),
  // How it is told: where the walk goes ("the copse", "Rowan", "(30, 26)"), the bush eaten at
  // ("the berry bush by the copse") or "bread", who was invited.
  label: v.optional(v.string()),
  because: v.optional(v.string()),
  // A walk to where this player was last seen (town-9uw): on arrival it is told if they are not in view there.
  seeking: v.optional(v.string()),
  // Game time it started, and for a wait, when it runs its course.
  since: v.number(),
  until: v.optional(v.number()),
  condition: v.optional(waitConditionValidator),
});
export type Commitment = Infer<typeof commitmentValidator>;

export type WaitEndReason = 'condition' | 'timedOut';

/**
 * Who a line is told to: the player themselves ("until you are hungry"), or someone watching them
 * (the spectator page's sheet, town-4rn.10: "until they are hungry").
 */
export type Told = 'you' | 'they';
const ARE = { you: 'you are', they: 'they are' };

/** "until Rowan is free", "for a while": how a wait is told. */
export function waitText(condition: WaitCondition, told: Told = 'you'): string {
  switch (condition.kind) {
    case 'someone':
      return 'until someone comes';
    case 'free':
      return `until ${condition.name} is free`;
    case 'berries':
      return 'until the berry bush has berries';
    case 'wheat':
      return 'until wheat is ripe';
    case 'hungry':
      return `until ${ARE[told]} hungry`;
    case 'lonely':
      return `until ${ARE[told]} lonely`;
    case 'tired':
      return `until ${ARE[told]} tired`;
    case 'while':
      return 'for a while';
  }
}

/** How the end of a wait is told (town-a4x.4). */
export function waitEndedText(condition: WaitCondition, reason: WaitEndReason): string {
  if (condition.kind === 'while') return 'You have waited a while.';
  if (reason === 'timedOut') return `You have waited a long while ${waitText(condition)}; you stop waiting.`;
  switch (condition.kind) {
    case 'someone':
      return 'Someone came into view: you stop waiting.';
    case 'free':
      return `${condition.name} is free now: you stop waiting.`;
    case 'berries':
      return 'The berry bush has berries again: you stop waiting.';
    case 'wheat':
      return 'There is ripe wheat in view: you stop waiting.';
    case 'hungry':
      return 'You are hungry now: you stop waiting.';
    case 'lonely':
      return 'You feel lonely now: you stop waiting.';
    case 'tired':
      return 'You are tired now: you stop waiting.';
  }
}

export type ActivityKind = 'fainted' | 'asleep' | 'collapsed' | 'talking' | 'joining' | 'inviting' | 'eating' | WorkKind | 'walking' | 'waiting' | 'sitting' | 'playing' | 'nothing';

/**
 * What the player is doing, as they are told it ("You are: ..."). Fainted and talking come first:
 * they override whatever the player last set out to do. This is the one ordered list of what a
 * character can be doing: the CLI's status line and the spectator page's sheet (`told: 'they'`)
 * both read it, so a new activity is added here.
 */
export function activityOf(opts: {
  fainted: boolean;
  // Asleep (town-4rn.3): where, as it is told ("on the ground").
  asleep?: string;
  // Too weak to stand (body.ts); they can still talk.
  collapsed?: boolean;
  talkingWith?: string[];
  // The other left while talking: they can still be answered for a short time (town-hld.13).
  canReplyTo?: string;
  // Accepted, walking over to meet: who with.
  meeting?: string[];
  /** They keep their seat at a table for it (seating.ts): the other comes. */
  keepsSeat?: boolean;
  invited?: string;
  // On the way into a group (town-a4x.8): whose, and whether waiting there to be welcomed.
  joining?: { names: string[]; waiting: boolean; invited: boolean };
  eating: boolean;
  // At some work with their hands (works.ts).
  working?: WorkKind;
  walking: boolean;
  // On a chair (town-7lw.1): what that is, in its kind's words; and who they play draughts with (town-7lw.2).
  sitting?: string;
  playing?: string;
  commitment?: Commitment;
  told?: Told;
}): { kind: ActivityKind; text: string; because?: string } {
  const c = opts.commitment;
  const told = opts.told ?? 'you';
  const because = c?.because ? { because: c.because } : {};
  const food = c?.kind === 'eat' && c.label ? c.label : 'a berry bush';
  const meal = `eating ${isFood(food) ? food : `at ${food}`}`;
  // Work that goes on through a talk, or a meal, is told with it, for the reason they gave for that; else for the one given with the invite.
  const at = opts.collapsed ? 'collapsed' : opts.eating ? meal : opts.working && goesOnTalking(opts.working) ? opts.working : undefined;
  const alongside = (text: string) => (at ? `${at}, ${text}` : text);
  const whyTalk = c?.kind === 'invite' || (at && c?.kind === (opts.eating ? 'eat' : opts.working && WORK_COMMITMENTS[opts.working])) ? because : {};
  if (opts.fainted) return { kind: 'fainted', text: 'fainted' };
  if (opts.asleep) return { kind: 'asleep', text: `asleep ${opts.asleep}`, ...(c?.kind === 'sleep' ? because : {}) };
  // A talk across the board is told beside it, as the conversation.
  if (opts.playing) return { kind: 'playing', text: alongside(`playing draughts with ${opts.playing}`) };
  if (opts.talkingWith?.length) {
    // The reason given with the invite carries into the conversation it led to.
    return {
      kind: 'talking',
      text: alongside(`talking with ${listOf(opts.talkingWith)}`),
      ...whyTalk,
    };
  }
  if (opts.canReplyTo) {
    return {
      kind: 'talking',
      text: alongside(
        told === 'you'
          ? `finishing a conversation: ${opts.canReplyTo} has left, and you can still reply`
          : `finishing a conversation with ${opts.canReplyTo}`,
      ),
    };
  }
  if (opts.meeting?.length) {
    const stays = at ?? (opts.keepsSeat ? opts.sitting : undefined);
    return {
      kind: 'talking',
      // Who is at work, eats or sits at a table stays there, and the other comes to them.
      text: stays ? `${stays}, and ${listOf(opts.meeting)} is walking over to talk with ${told === 'you' ? 'you' : 'them'}` : `walking over to talk with ${listOf(opts.meeting)}`,
      ...whyTalk,
    };
  }
  if (opts.joining) {
    const j = opts.joining;
    const group = `${listOf(j.names)}`;
    return {
      kind: j.invited ? 'talking' : 'joining',
      text: j.waiting ? alongside(`waiting for ${group} to welcome ${told === 'you' ? 'you' : 'them'}`) : j.invited ? `walking over to talk with ${group}` : `joining ${group}`,
      ...(c?.kind === 'join' ? because : whyTalk),
    };
  }
  if (opts.invited) {
    return { kind: 'inviting', text: alongside(`waiting for ${opts.invited}'s answer`), ...whyTalk };
  }
  if (opts.collapsed) return { kind: 'collapsed', text: 'collapsed' };
  if (opts.eating) {
    return { kind: 'eating', text: meal, ...(c?.kind === 'eat' ? because : {}) };
  }
  if (opts.working) {
    return { kind: opts.working, text: opts.working, ...(c?.kind === WORK_COMMITMENTS[opts.working] ? because : {}) };
  }
  if (opts.walking) {
    return { kind: 'walking', text: c?.kind === 'walk' && c.label ? `walking to ${c.label}` : 'walking', ...(c?.kind === 'walk' ? because : {}) };
  }
  if (c?.kind === 'wait' && c.condition) {
    return { kind: 'waiting', text: `waiting ${waitText(c.condition, told)}`, ...because };
  }
  if (opts.sitting) return { kind: 'sitting', text: opts.sitting };
  return { kind: 'nothing', text: 'doing nothing' };
}

function listOf(names: string[]) {
  return names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** Of all work alike (town-ryd.2): what does not get through to someone eating does not to someone at work. */
const WORK_SHIELD = 0.3;

/**
 * Shields (town-a4x.4): final salience must exceed the shield of what the player is doing for
 * news to wake them. Activity ends and guaranteed break-throughs (critical needs, fainting,
 * removal) always wake; fainted and sleeping players are woken by nothing else.
 */
export const SHIELDS: Record<ActivityKind, number> = {
  nothing: 0.05,
  sitting: 0.05,
  collapsed: 0.05,
  waiting: 0.1,
  walking: 0.2,
  eating: 0.3,
  ...(Object.fromEntries(WORK_KINDS.map((work) => [work, WORK_SHIELD])) as Record<WorkKind, number>),
  inviting: 0.3,
  joining: 0.3,
  talking: 0.6,
  playing: 0.6,
  fainted: Infinity,
  asleep: Infinity,
};

/**
 * Whether an invite wakes them whatever its score (town-a4x.18): awake and in no conversation, however far off the inviter is
 * and however often they asked, as it lapses within a minute. `talking` also covers walking over to a talk they said yes to.
 */
export function invitesWake(doing: ActivityKind, inConversation: boolean) {
  return !inConversation && doing !== 'talking' && doing !== 'asleep' && doing !== 'fainted';
}

/** A reason as given: trimmed, at most MAX_BECAUSE characters; empty is none. */
export function checkBecause(because: string | undefined): string | undefined | { problem: string } {
  if (because === undefined) return undefined;
  const t = because.trim();
  if (!t) return undefined;
  if (t.length > MAX_BECAUSE) return { problem: `A reason (--because) can be at most ${MAX_BECAUSE} characters.` };
  return t;
}

/**
 * What a player in a saved world is doing (activityOf), from its conversations and the player:
 * `look`, `character` and the activity log (town-a4x.11) share it. `queued`: a command sent but
 * not yet applied by the engine, told as if it had been.
 */
export function activityIn(
  world: { conversations: Iterable<LiveConversationLike & { participants: Array<{ playerId: string }> }>; draughts?: Iterable<DraughtsTable> },
  me: {
    id: string;
    hunger?: { faintedFor?: number };
    sleep?: { on: string };
    collapsed?: unknown;
    seat?: { kind: string; table?: number[][] };
    pathfinding?: { meeting?: unknown; atWork?: unknown };
    eating?: unknown;
    tilling?: unknown;
    farming?: { doing: Farming['doing'] };
    crafting?: { doing: Craft };
    commitment?: Commitment;
  },
  nameOf: (id: string) => string,
  queued?: Commitment,
  told: Told = 'you',
) {
  const walking = queued ? queued.kind === 'walk' : !!me.pathfinding && !me.pathfinding.meeting && !me.pathfinding.atWork;
  const eating = queued ? queued.kind === 'eat' : !!me.eating;
  const working = queued
    ? WORK_KINDS.find((w) => WORK_COMMITMENTS[w] === queued.kind)
    : workOf(me);
  const commitment = queued ?? me.commitment;
  const asleep = queued ? queued.kind === 'sleep' : !!me.sleep;
  const playing = gameOf(world.draughts, me.id);
  const mine = sortConversations(world.conversations, me.id);
  const others = (c: { participants: Array<{ playerId: string }> }) =>
    c.participants.map((m) => m.playerId).filter((id) => id !== me.id);
  const state = mine.active && deriveConversationState(mine.active as any)?.state;
  // On the way into a group (town-a4x.8), or waiting there.
  let joining: { names: string[]; waiting: boolean; invited: boolean } | undefined;
  for (const c of world.conversations) {
    const a = (c as { arrivals?: Array<{ playerId: string; status: string; via: string }> }).arrivals?.find(
      (x) => x.playerId === me.id && x.status !== 'invited',
    );
    if (a) joining = { names: others(c).map(nameOf), waiting: a.status === 'waiting', invited: a.via === 'invite' };
  }
  return activityOf({
    fainted: me.hunger?.faintedFor !== undefined,
    ...(me.collapsed ? { collapsed: true } : {}),
    ...(asleep ? { asleep: SLEEP_SPOTS[(me.sleep?.on ?? 'ground') as SleepSpotId]?.told ?? 'on the ground' } : {}),
    ...(mine.active && !mine.active.leaving
      ? state === 'accepted'
        ? { meeting: others(mine.active).map(nameOf) }
        : { talkingWith: others(mine.active).map(nameOf) }
      : mine.active?.leaving && mine.active.leaving.leaver !== me.id
        ? { canReplyTo: nameOf(mine.active.leaving.leaver) }
        : {}),
    ...(mine.outgoing ? { invited: nameOf(partnerIn(mine.outgoing, me.id) ?? '') } : {}),
    ...(joining ? { joining } : {}),
    eating,
    ...(me.seat ? { sitting: SEATING_KINDS[me.seat.kind]?.activity, keepsSeat: !!me.seat.table } : {}),
    ...(playing ? { playing: nameOf(playing.other) } : {}),
    working,
    walking,
    commitment,
    told,
  });
}
