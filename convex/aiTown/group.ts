// Conversations as F-formation groups of two to six (town-a4x.8, milestone town-a4x.17).
//
// A conversation starts as today: one invite, two people. Once they are talking it can take
// newcomers, who are kept apart from its members until admitted (`arrivals`), so everything that
// reads a conversation's participants still sees only the people in it:
//   - join-in: walk into the ring (p-space) around the group's centre (o-space); the members are
//     told "<name> is joining"; any member's welcome admits them. Not welcomed within
//     WELCOME_TIMEOUT of arriving, they are told nobody made room.
//   - an invite from a member: the invitee answers as to any invite; accepting walks them into
//     the ring, where they are admitted without a welcome.
// At GROUP_MAX members a group is full. Leaving is one action: the group goes on while two or more
// remain. When one of the last two leaves, the other can still reply for a short time, whether
// the conversation ever grew or not (town-hld.38); a newcomer already let in still joins them
// (town-hld.2).
//
// Older CLIs (contract below 0.4.0) know one partner only, and built-in characters talk in pairs:
// a conversation with either in it never grows, and neither joins one. The player API checks the
// contracts (the engine can't see them); membership only ever grows by admitting someone it
// checked, so a group of three or more is made only of players on 0.4 or later.
import { Infer, ObjectType, v } from 'convex/values';
import { GameId, parseGameId, playerId } from './ids';
import type { Conversation } from './conversation';
import type { Game } from './game';
import type { Player } from './player';
import { Point } from '../util/types';
import { distance } from '../util/geometry';
import { blocked, movePlayer, stopPlayer } from './movement';
import { meetingTime, shortestWalk } from './meeting';
import { goesOnWith } from './crafting';
import { besideTable, keepsSeat, tablemates } from './seating';
import { INVITE_TIMEOUT } from '../constants';
import { ConversationMembership } from './conversationMembership';

export const GROUP_MAX = 6;
/** How long a newcomer stands in the ring waiting to be welcomed. */
export const WELCOME_TIMEOUT = INVITE_TIMEOUT;
/** How far from the group's centre (cells) a newcomer has arrived: the personal zone, and a bit. */
const IN_RING = 2.5;
/** How far from the centre the ring's cells are looked for. */
const RING_RADIUS = 2;

export const serializedArrival = {
  playerId,
  via: v.union(v.literal('invite'), v.literal('joinIn')),
  // The member who invited them (via invite).
  by: v.optional(playerId),
  // The member who welcomed them first (via joinIn): the one credited (town-hld.9).
  welcomedBy: v.optional(playerId),
  // invited: the invite waits for an answer; walking: on the way to the ring; waiting: in the
  // ring, not yet welcomed.
  status: v.union(v.literal('invited'), v.literal('walking'), v.literal('waiting')),
  since: v.number(),
  // Answer, arrive or be welcomed by then.
  until: v.number(),
  welcomed: v.optional(v.boolean()),
  spot: v.optional(v.object({ x: v.number(), y: v.number() })),
};
export type SerializedArrival = ObjectType<typeof serializedArrival>;
export type Arrival = Omit<SerializedArrival, 'playerId' | 'by' | 'welcomedBy'> & {
  playerId: GameId<'players'>;
  by?: GameId<'players'>;
  welcomedBy?: GameId<'players'>;
};
export const parseArrival = ({ by, welcomedBy, ...a }: SerializedArrival): Arrival => ({
  ...a,
  playerId: parseGameId('players', a.playerId),
  ...(by ? { by: parseGameId('players', by) } : {}),
  ...(welcomedBy ? { welcomedBy: parseGameId('players', welcomedBy) } : {}),
});

/** Let in already: walking over on a member's invite, or welcomed. Admitted on arriving. */
export const letIn = (a: Arrival) => a.status === 'walking' && (a.via === 'invite' || !!a.welcomed);

export const joinEndReasonValidator = v.union(
  v.literal('declined'),
  v.literal('withdrawn'),
  v.literal('timedOut'),
  v.literal('notWelcomed'),
  v.literal('full'),
  v.literal('ended'),
  v.literal('inConversation'),
  v.literal('fainted'),
  v.literal('removed'),
  // Fell asleep (town-4rn.3).
  v.literal('asleep'),
  // Died (town-0jt.1).
  v.literal('died'),
);
export type JoinEndReason = Infer<typeof joinEndReasonValidator>;
export type MemberGoneReason = 'left' | 'removed' | 'fainted' | 'asleep' | 'died';

const members = (c: Conversation) => [...c.participants.keys()];

/** The group's centre (o-space): where its members stand, on average. */
export function centreOf(game: Game, c: Conversation): Point {
  const at = members(c)
    .map((id) => game.world.players.get(id)?.position)
    .filter((p): p is Point => !!p);
  return middleOf(at);
}
function middleOf(at: Point[]): Point {
  if (!at.length) return { x: 0, y: 0 };
  return {
    x: at.reduce((s, p) => s + p.x, 0) / at.length,
    y: at.reduce((s, p) => s + p.y, 0) / at.length,
  };
}

type Joins = Pick<Player, 'position' | 'seat' | 'tilling' | 'farming' | 'crafting' | 'eating'>;
/**
 * Whether someone joins a talk from where they are: they are at work that goes on through it (works.ts), at a meal or at a table, and in its
 * ring already; or they are at the table of someone in it (town-eno.23). `members`: those in it.
 */
export const joinsFromHere = (who: Joins, members: Array<Pick<Player, 'position' | 'seat'>>) =>
  isAtTheirTable(who, members) || ((!!goesOnWith(who) || keepsSeat(who)) && distance(who.position, middleOf(members.map((m) => m.position))) <= IN_RING);
/** On a chair at the table of one of them, or beside it. */
const isAtTheirTable = (who: Pick<Player, 'position' | 'seat'>, members: Array<Pick<Player, 'position' | 'seat'>>) => members.some((m) => (keepsSeat(who) && tablemates(who, m)) || besideTable(who, m));
const present = (game: Game, c: Conversation) => members(c).flatMap((id) => game.world.players.get(id) ?? []);

/** Whether a newcomer can come in now, or why not. */
export function whyClosed(c: Conversation): 'ending' | 'notTalking' | 'full' | null {
  if (c.leaving) return 'ending';
  if (c.state()?.state !== 'talking') return 'notTalking';
  if (c.participants.size + c.arrivals.filter((a) => a.status !== 'invited').length >= GROUP_MAX) return 'full';
  return null;
}

/**
 * The conversation a player is on their way into, or waiting to be welcomed in, if any: that
 * makes them busy. An invite into a group waiting for their answer doesn't (town-vfd: pending
 * invites never block).
 */
export function joiningOf(game: Game, id: GameId<'players'>) {
  for (const conversation of game.world.conversations.values()) {
    const arrival = conversation.arrivals.find((a) => a.playerId === id && a.status !== 'invited');
    if (arrival) return { conversation, arrival };
  }
  return undefined;
}

/** Every way into a group a player has: invites waiting for their answer and a join under way. */
export function arrivalsOf(game: Game, id: GameId<'players'>) {
  return [...game.world.conversations.values()].flatMap((conversation) =>
    conversation.arrivals.filter((a) => a.playerId === id).map((arrival) => ({ conversation, arrival })),
  );
}

/**
 * A player going into a conversation (`into`): every other invite to or from them closes, as when
 * accepting any invite (town-vfd), and so does every other way into a group.
 */
export function closeOtherInvites(game: Game, now: number, into: Conversation, player: Player) {
  for (const other of [...game.world.conversations.values()]) {
    if (other.id === into.id) continue;
    if (other.participants.has(player.id) && other.state()?.state === 'invited') {
      other.end(game, now, { reason: 'inConversation', by: player.id }, []);
    }
  }
  for (const { conversation, arrival } of arrivalsOf(game, player.id)) {
    if (conversation.id === into.id) continue;
    endArrival(game, now, conversation, arrival, 'inConversation', arrival.by && arrival.status === 'invited' ? [arrival.by] : conversation.participants.size ? [...conversation.participants.keys()] : []);
  }
}

/**
 * A free cell in the ring for `player`: the walkable, unoccupied cell nearest the centre that no
 * other newcomer is heading for and that `player` can walk to; nearer the player on ties.
 */
export function ringSpot(game: Game, now: number, c: Conversation, player: Player): { spot: Point; steps: number } | null {
  const centre = centreOf(game, c);
  if (joinsFromHere(player, present(game, c))) return { spot: { ...player.position }, steps: 0 };
  const taken = c.arrivals.filter((a) => a.playerId !== player.id && a.spot).map((a) => a.spot!);
  const cells: Point[] = [];
  for (let dx = -RING_RADIUS; dx <= RING_RADIUS; dx++) {
    for (let dy = -RING_RADIUS; dy <= RING_RADIUS; dy++) {
      const p = { x: Math.round(centre.x) + dx, y: Math.round(centre.y) + dy };
      if (distance(p, centre) > IN_RING) continue;
      if (taken.some((t) => t.x === p.x && t.y === p.y)) continue;
      if (blocked(game, now, p, player.id)) continue;
      cells.push(p);
    }
  }
  cells.sort(
    (a, b) => distance(a, centre) - distance(b, centre) || distance(a, player.position) - distance(b, player.position),
  );
  for (const spot of cells) {
    if (distance(spot, player.position) < 0.5) return { spot, steps: 0 };
    const walk = shortestWalk(game.worldMap, player.position, spot);
    if (walk) return { spot, steps: walk.length - 1 };
  }
  return null;
}

function walkIn(game: Game, now: number, c: Conversation, player: Player, arrival: Arrival) {
  const ring = ringSpot(game, now, c, player);
  if (!ring) return false;
  arrival.spot = ring.spot;
  stopPlayer(player);
  if (ring.steps > 0) movePlayer(game, now, player, ring.spot, false, c.id);
  return true;
}

/** `player` joins in: walks into the ring; the members are told. Throws when they can't. */
export function startJoin(game: Game, now: number, c: Conversation, player: Player, label?: string) {
  const closed = whyClosed(c);
  if (closed) throw new Error(`${player.id} can't join ${c.id}: ${closed}`);
  if (c.participants.has(player.id) || joiningOf(game, player.id)) {
    throw new Error(`${player.id} is already in or joining a conversation`);
  }
  if (game.world.activeConversation(player.id)) throw new Error(`${player.id} is in a conversation`);
  const arrival: Arrival = { playerId: player.id, via: 'joinIn', status: 'walking', since: now, until: now };
  const ring = ringSpot(game, now, c, player);
  if (!ring) throw new Error(`${player.id} can't reach ${c.id}: no free place in its ring`);
  arrival.until = now + meetingTime(ring.steps);
  c.arrivals.push(arrival);
  walkIn(game, now, c, player, arrival);
  // Someone at work or at a meal there goes on with it, for the reason they gave for that.
  if (ring.steps || !goesOnWith(player)) player.commitment = { kind: 'join', since: now, ...(label ? { label } : {}) };
  game.recordEvent({ kind: 'joining', conversationId: c.id, joiner: player.id, members: members(c) }, members(c));
}

/** A member invites `invitee` into the group. Throws when they can't. */
export function inviteToGroup(game: Game, now: number, c: Conversation, member: Player, invitee: Player) {
  const closed = whyClosed(c);
  if (closed) throw new Error(`${member.id} can't invite into ${c.id}: ${closed}`);
  if (!c.participants.has(member.id)) throw new Error(`${member.id} is not in ${c.id}`);
  if (c.participants.has(invitee.id) || c.arrivals.some((a) => a.playerId === invitee.id)) {
    throw new Error(`${invitee.id} is already in or invited into ${c.id}`);
  }
  if (joiningOf(game, invitee.id) || game.world.activeConversation(invitee.id)) {
    throw new Error(`${invitee.id} is already in or joining a conversation`);
  }
  c.arrivals.push({ playerId: invitee.id, via: 'invite', by: member.id, status: 'invited', since: now, until: now + INVITE_TIMEOUT });
  game.recordEvent(
    { kind: 'invited', conversationId: c.id, inviter: member.id, invitee: invitee.id, members: members(c) },
    [invitee.id],
  );
}

/** The invitee accepts: they walk into the ring, and are admitted on arriving. */
export function acceptGroupInvite(game: Game, now: number, c: Conversation, player: Player) {
  const arrival = c.arrivals.find((a) => a.playerId === player.id && a.status === 'invited');
  if (!arrival) throw new Error(`${player.id} has no invite into ${c.id}`);
  if (whyClosed(c) === 'full') {
    endArrival(game, now, c, arrival, 'full', [player.id]);
    return;
  }
  // Accepting ends no work that goes on through a talk, and no meal: they join from where they are, or not until they stop it.
  const doing = goesOnWith(player);
  const here = joinsFromHere(player, present(game, c));
  if (doing && !here) throw new Error(`${player.id} can't join ${c.id} while ${doing}: outsideRing`);
  const ring = ringSpot(game, now, c, player);
  if (!ring) throw new Error(`${player.id} can't reach ${c.id}: no free place in its ring`);
  arrival.status = 'walking';
  arrival.until = now + meetingTime(ring.steps);
  walkIn(game, now, c, player, arrival);
  if (arrival.by) {
    game.recordEvent({ kind: 'accepted', conversationId: c.id, inviter: arrival.by, invitee: player.id, ...(here ? { here } : {}), ...(doing ? { goesOn: [{ playerId: player.id, doing }] } : {}) }, [arrival.by]);
  }
  closeOtherInvites(game, now, c, player);
}

/** The invitee says no. */
export function declineGroupInvite(game: Game, now: number, c: Conversation, player: Player) {
  const arrival = c.arrivals.find((a) => a.playerId === player.id && a.status === 'invited');
  if (!arrival) throw new Error(`${player.id} has no invite into ${c.id}`);
  endArrival(game, now, c, arrival, 'declined', arrival.by ? [arrival.by] : []);
}

/** A newcomer stops on their way in (town leave). The members told they were joining are told. */
export function withdrawArrival(game: Game, now: number, c: Conversation, player: Player) {
  const arrival = c.arrivals.find((a) => a.playerId === player.id);
  if (!arrival) throw new Error(`${player.id} is not joining ${c.id}`);
  const tell = arrival.via === 'joinIn' ? members(c) : arrival.by && arrival.status === 'invited' ? [arrival.by] : members(c);
  endArrival(game, now, c, arrival, arrival.status === 'invited' ? 'declined' : 'withdrawn', tell);
}

/** A member welcomes someone joining in: admitted now if they are in the ring, else on arriving. */
export function welcome(game: Game, now: number, c: Conversation, member: Player, joiner: GameId<'players'>) {
  if (!c.participants.has(member.id)) throw new Error(`${member.id} is not in ${c.id}`);
  // Someone else's welcome got there first and they are in already: nothing to do (town-hld.39).
  if (c.participants.has(joiner)) return;
  const arrival = c.arrivals.find((a) => a.playerId === joiner && a.status !== 'invited');
  if (!arrival) throw new Error(`${joiner} is not joining ${c.id}`);
  // The first welcome is the one credited (town-hld.9); a later one changes nothing.
  arrival.welcomedBy ??= member.id;
  if (arrival.status === 'waiting') admit(game, now, c, arrival);
  else arrival.welcomed = true;
}

/** Into the group: a member from now on. Everyone in it is told. */
export function admit(game: Game, now: number, c: Conversation, arrival: Arrival, by?: GameId<'players'>) {
  if (c.participants.size >= GROUP_MAX) {
    endArrival(game, now, c, arrival, 'full', [arrival.playerId]);
    return;
  }
  c.arrivals = c.arrivals.filter((a) => a !== arrival);
  // They arrive in the time to reply after a leave (town-hld.2): the one still there has
  // company, so it is a conversation again, and the one who left is a former member.
  if (c.leaving) {
    if (!c.formerMembers.includes(c.leaving.leaver)) c.formerMembers.push(c.leaving.leaver);
    delete c.leaving;
  }
  // Who let them in: the first to welcome them, or the member who invited them. (`by` on a
  // join-in is the welcomer in worlds saved before `welcomedBy`.)
  const welcomer = by ?? arrival.welcomedBy ?? arrival.by;
  const before = members(c);
  c.participants.set(
    arrival.playerId,
    new ConversationMembership({
      playerId: arrival.playerId,
      invited: arrival.since,
      status: { kind: 'participating', started: now },
      ...(arrival.via === 'joinIn' && welcomer ? { welcomedBy: welcomer } : {}),
    }),
  );
  c.grown = true;
  const player = game.world.players.get(arrival.playerId);
  if (player) {
    stopPlayer(player);
    if (player.commitment?.kind === 'join') delete player.commitment;
    // In a conversation now: every other invite to or from them closes.
    closeOtherInvites(game, now, c, player);
  }
  const all = members(c);
  game.recordEvent(
    { kind: 'joined', conversationId: c.id, joiner: arrival.playerId, members: all, ...(welcomer ? { by: welcomer } : {}) },
    before,
  );
  game.recordEvent(
    { kind: 'admitted', conversationId: c.id, joiner: arrival.playerId, members: all, ...(welcomer ? { by: welcomer } : {}) },
    [arrival.playerId],
  );
}

/** A newcomer's way in ends without them joining; `tell` are told why (the newcomer is told too). */
export function endArrival(
  game: Game,
  now: number,
  c: Conversation,
  arrival: Arrival,
  reason: JoinEndReason,
  tell: string[] = [],
  quiet = false,
) {
  c.arrivals = c.arrivals.filter((a) => a !== arrival);
  const player = game.world.players.get(arrival.playerId);
  if (player) {
    if (player.pathfinding?.meeting === c.id) stopPlayer(player);
    if (player.commitment?.kind === 'join') delete player.commitment;
  }
  // They caused it (declined, withdrew, went elsewhere): not told.
  const caused = reason === 'declined' || reason === 'withdrawn' || reason === 'inConversation';
  const present = (id: string) => game.world.players.has(id as GameId<'players'>);
  const data = {
    kind: 'joinEnded' as const,
    conversationId: c.id,
    joiner: arrival.playerId,
    via: arrival.via,
    reason,
    members: members(c),
    ...(arrival.by ? { by: arrival.by } : {}),
  };
  // The newcomer's own copy ends what they were doing (`self`); the others' is news.
  if (!caused && !quiet && present(arrival.playerId)) game.recordEvent({ ...data, self: true }, [arrival.playerId]);
  const others = [...new Set(tell)].filter((id) => id !== arrival.playerId && present(id));
  if (others.length) game.recordEvent(data, others);
}

/** Every step: invites time out, walkers arrive (or give up), newcomers wait to be welcomed. */
export function tickArrivals(game: Game, now: number, c: Conversation) {
  for (const arrival of [...c.arrivals]) {
    const player = game.world.players.get(arrival.playerId);
    if (!player) {
      c.arrivals = c.arrivals.filter((a) => a !== arrival);
      continue;
    }
    if (arrival.status === 'invited') {
      if (arrival.until < now) endArrival(game, now, c, arrival, 'timedOut', arrival.by ? [arrival.by] : []);
      continue;
    }
    if (arrival.status === 'waiting') {
      if (arrival.until < now) endArrival(game, now, c, arrival, 'notWelcomed');
      continue;
    }
    // Walking in.
    if (player.pathfinding) {
      if (arrival.until < now) endArrival(game, now, c, arrival, 'timedOut');
      continue;
    }
    if (distance(player.position, centreOf(game, c)) <= IN_RING || isAtTheirTable(player, present(game, c))) {
      if (arrival.via === 'invite' || arrival.welcomed) admit(game, now, c, arrival);
      else {
        arrival.status = 'waiting';
        arrival.until = now + WELCOME_TIMEOUT;
      }
      continue;
    }
    if (arrival.until < now || !walkIn(game, now, c, player, arrival)) endArrival(game, now, c, arrival, 'timedOut');
  }
}

/** Every newcomer's way in ends with the conversation (or as it closes to newcomers). */
export function endAllArrivals(game: Game, now: number, c: Conversation, reason: JoinEndReason = 'ended') {
  for (const arrival of [...c.arrivals]) {
    endArrival(game, now, c, arrival, reason, arrival.via === 'invite' && arrival.status === 'invited' && arrival.by ? [arrival.by] : []);
  }
}

/** A member of a group of three or more goes: the rest go on, and are told. */
export function dropMember(game: Game, now: number, c: Conversation, player: Player, reason: MemberGoneReason) {
  if (reason !== 'died') c.goodTalk(game, player.id);
  c.participants.delete(player.id);
  if (!c.formerMembers.includes(player.id)) c.formerMembers.push(player.id);
  if (c.isTyping?.playerId === player.id) delete c.isTyping;
  if (player.pathfinding?.meeting === c.id) stopPlayer(player);
  const remaining = members(c);
  game.recordEvent({ kind: 'memberLeft', conversationId: c.id, leaver: player.id, reason, remaining }, remaining);
  const agent = [...game.world.agents.values()].find((a) => a.playerId === player.id);
  if (agent) agent.lastConversation = now;
}

/** A conversation that is a group (grew past two at some point, or is past two now). */
export const isGroup = (c: Conversation) => c.grown || c.participants.size > 2;
