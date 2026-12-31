import { ObjectType, v } from 'convex/values';
import { GameId, parseGameId } from './ids';
import { conversationId, playerId } from './ids';
import { Player } from './player';
import { inputHandler } from './inputHandler';

import {
  TYPING_TIMEOUT,
  CONVERSATION_DISTANCE,
  INVITE_TIMEOUT,
  INVITER_QUIET_NUDGE,
  LEAVE_WINDOW,
  QUIET_CONVERSATION_END,
  QUIET_CONVERSATION_NUDGE,
  MIDPOINT_THRESHOLD,
} from '../constants';
import { distance, normalize, vector } from '../util/geometry';
import { Point } from '../util/types';
import { Game } from './game';
import { stopPlayer, blocked, movePlayer } from './movement';
import { ConversationMembership, serializedConversationMembership } from './conversationMembership';
import { parseMap, serializeMap } from '../util/object';
import {
  AfterLeave,
  ConversationEnding,
  afterLeaveValidator,
  checkInvite,
  conversationStateValidator,
  deriveConversationState,
  endReasonValidator,
} from './conversationState';
import { messageEvents } from './perception';
import { DAY_MS } from './clock';
import { creditMessage } from './social';
import { GoesOn, meetingPlan, meetingTime, shortestWalk, walkBeside } from './meeting';
import { goesOnWith, workThroughTalk } from './crafting';
import { besideTable, keepsSeat, tablemates } from './seating';
import { mustStaySeated } from './draughts';
import {
  Arrival,
  MemberGoneReason,
  acceptGroupInvite,
  arrivalsOf,
  joiningOf,
  declineGroupInvite,
  inviteToGroup,
  startJoin,
  welcome,
  withdrawArrival,
  centreOf,
  dropMember,
  endAllArrivals,
  endArrival,
  isGroup,
  letIn,
  parseArrival,
  serializedArrival,
  tickArrivals,
} from './group';

// Notices from the game itself about a conversation (town-a6y) reach both players as a message
// from "The town" (a message event whose author is no player): the text says what happened and
// what they can do, as any client already shows a message.
import { TOWN_VOICE, playerName } from './names';
export { TOWN_VOICE };
export const QUIET_NUDGE_TEXT =
  'Nobody has spoken for a minute. Say something (town say), or leave (town leave). ' +
  'If it stays quiet for another minute, the conversation ends.';
/** How near in time, by the town's clock, two meals in one conversation are one that was shared (town-eno.25). */
export const SHARED_MEAL_WITHIN = DAY_MS / 4;
export const QUIET_END_TEXT = 'Nobody spoke for two minutes, so the conversation has ended.';

/** Near enough to talk without walking: next to each other, or at the same table (town-7lw.1), one of them on a chair and the other perhaps beside it (town-eno.23). */
export const closeEnough = (a: Pick<Player, 'position' | 'seat'>, b: Pick<Player, 'position' | 'seat'>) => distance(a.position, b.position) < CONVERSATION_DISTANCE || tablemates(a, b) || besideTable(a, b);

/** Whether someone is not to be moved for a talk: they are on a chair (town-7lw.1), or at work or a meal that goes on through it. */
const staysPut = (p: Player) => !!p.seat || !!goesOnWith(p) || !!p.collapsed || p.liftedBy !== undefined;
/** Nor turned: who eats turns to those they talk with, as they need not face their food. */
const keepsFacing = (p: Player) => !!p.seat || !!workThroughTalk(p);

type Stands = { id: string; position: Point; pathfinding?: unknown };
type Meets = Stands & Pick<Player, 'collapsed' | 'seat' | 'tilling' | 'farming' | 'crafting' | 'eating'>;
/**
 * How two come together once an invite is accepted. `here`: they are near enough already. `steps`: the longer walk; both walk, but for
 * who goes on with their work or meal (`goesOn`), or keeps a seat at a table (`keepsSeat`): the other comes to them.
 */
export type Meeting =
  | { ok: true; here?: true; steps: number; goesOn: GoesOn; keepsSeat?: string }
  // Why not: both are at work, or at a meal, that keeps them where they are; there is no free place beside the one who is; or no way between them.
  | { ok: false; reason: 'bothStay' | 'noRoom' | 'noWay' };

/** Whether the other comes all the way to someone: they go on with their work or meal, keep a seat at a table, or can't get up. */
const isComeTo = (p: Meets) => !!goesOnWith(p) || keepsSeat(p) || !!p.collapsed;

/** The rule for it, for the engine and the player API alike. `everyone`: in the town. */
export function planMeeting(map: Parameters<typeof meetingPlan>[0], inviter: Meets, invitee: Meets, everyone: Iterable<Stands>): Meeting {
  const goesOn = [inviter, invitee].flatMap((p) => {
    const doing = goesOnWith(p);
    return doing ? [{ playerId: p.id, doing }] : [];
  });
  if (closeEnough(inviter, invitee)) return { ok: true, here: true, steps: 0, goesOn };
  // Whoever can't get up is come to, whatever the other is at.
  const down = [inviter, invitee].filter((p) => p.collapsed);
  if (down.length === 1) {
    const [stays, walks] = down[0] === inviter ? [inviter, invitee] : [invitee, inviter];
    const walk = goesOnWith(walks) ? null : walkBeside(map, walks.position, stays.position, positionsBut(everyone, walks.id));
    if (walk) return { ok: true, steps: walk.steps, goesOn: [] };
  }
  if (down.length) return { ok: false, reason: shortestWalk(map, inviter.position, invitee.position) ? 'bothStay' : 'noWay' };
  if (goesOn.length > 1) return { ok: false, reason: shortestWalk(map, inviter.position, invitee.position) ? 'bothStay' : 'noWay' };
  if (!goesOn.length) {
    // From a seat at a table nobody gets up while the other can come to them.
    const seated = [inviter, invitee].filter(keepsSeat);
    const comes = seated.length === 1 ? walkBeside(map, (seated[0] === inviter ? invitee : inviter).position, seated[0].position, positionsBut(everyone, (seated[0] === inviter ? invitee : inviter).id)) : null;
    if (comes) return { ok: true, steps: comes.steps, goesOn, keepsSeat: seated[0].id };
    const plan = meetingPlan(map, inviter.position, invitee.position, standingBut(everyone, inviter.id, invitee.id));
    return plan ? { ok: true, steps: plan.steps, goesOn } : { ok: false, reason: 'noWay' };
  }
  const [stays, walks] = goesOn[0].playerId === inviter.id ? [inviter, invitee] : [invitee, inviter];
  const walk = walkBeside(map, walks.position, stays.position, positionsBut(everyone, walks.id));
  if (walk) return { ok: true, steps: walk.steps, goesOn };
  return { ok: false, reason: shortestWalk(map, walks.position, stays.position) ? 'noRoom' : 'noWay' };
}
const positionsBut = (everyone: Iterable<Stands>, id: string) => [...everyone].filter((p) => p.id !== id).map((p) => p.position);

/** Where everyone but these two stands who is not walking. */
const standingBut = (everyone: Iterable<Stands>, ...ids: string[]) => [...everyone].filter((p) => !ids.includes(p.id) && !p.pathfinding).map((p) => p.position);

/** Someone who stopped between two cells steps onto the nearest free one. */
function stepOntoCell(game: Game, now: number, player: Player, conversationId: string) {
  const { x, y } = player.position;
  const cell = [Math.floor(x), Math.ceil(x)]
    .flatMap((cx) => [Math.floor(y), Math.ceil(y)].map((cy) => ({ x: cx, y: cy })))
    .filter((p) => !blocked(game, now, p, player.id))
    .sort((a, b) => distance(a, player.position) - distance(b, player.position))[0];
  if (cell) movePlayer(game, now, player, cell, true, conversationId);
}

export class Conversation {
  id: GameId<'conversations'>;
  creator: GameId<'players'>;
  created: number;
  isTyping?: {
    playerId: GameId<'players'>;
    messageUuid: string;
    since: number;
  };
  lastMessage?: {
    author: GameId<'players'>;
    timestamp: number;
  };
  numMessages: number;
  participants: Map<GameId<'players'>, ConversationMembership>;
  // After a player left while talking: `leaver` is free and no longer a participant; the
  // remaining participant can still reply until `until` (LEAVE_WINDOW), and their messages reach
  // the leaver. It closes when they leave, on an invite to or from them, or when the time is up.
  leaving?: {
    leaver: GameId<'players'>;
    since: number;
    until: number;
    // Messages the remaining participant sent after the leave.
    messages: number;
  };
  // The invitee was told the inviter has said nothing yet (INVITER_QUIET_NUDGE).
  nudged?: boolean;
  // Both were told the conversation has gone quiet (QUIET_CONVERSATION_NUDGE): when the silence
  // they were told about started, so a new silence is told again.
  quietNudged?: number;
  // After the accept: the time by which they must have met, allowing for the walk chosen
  // (town-6wn). Before it, the invite waits INVITE_TIMEOUT for an answer.
  meetBy?: number;
  // Groups (town-a4x.8, group.ts): newcomers on their way in, not yet members; whether it ever
  // grew past two; members who left while it went on (archived with it).
  arrivals: Arrival[];
  grown?: boolean;
  formerMembers: GameId<'players'>[];
  // Who finished a meal while talking here: when the last was, by the town's clock, and with whom they were told they shared one.
  meals: Array<{ playerId: GameId<'players'>; at: number; told: GameId<'players'>[] }>;

  constructor(serialized: SerializedConversation) {
    const { id, creator, created, isTyping, lastMessage, numMessages, participants, nudged } =
      serialized;
    this.nudged = nudged;
    this.quietNudged = serialized.quietNudged;
    this.meetBy = serialized.meetBy;
    this.arrivals = (serialized.arrivals ?? []).map(parseArrival);
    this.grown = serialized.grown;
    this.formerMembers = (serialized.formerMembers ?? []).map((id) => parseGameId('players', id));
    this.meals = (serialized.meals ?? []).map(({ playerId, at, told }) => ({ playerId: parseGameId('players', playerId), at, told: told.map((id) => parseGameId('players', id)) }));
    // `lastWord` is the older name, read so a world saved by an older version still loads.
    const leaving = serialized.leaving ?? serialized.lastWord;
    this.id = parseGameId('conversations', id);
    this.creator = parseGameId('players', creator);
    this.created = created;
    this.isTyping = isTyping && {
      playerId: parseGameId('players', isTyping.playerId),
      messageUuid: isTyping.messageUuid,
      since: isTyping.since,
    };
    this.lastMessage = lastMessage && {
      author: parseGameId('players', lastMessage.author),
      timestamp: lastMessage.timestamp,
    };
    this.numMessages = numMessages;
    this.participants = parseMap(participants, ConversationMembership, (m) => m.playerId);
    this.leaving = leaving && {
      leaver: parseGameId('players', leaving.leaver),
      since: leaving.since,
      until: leaving.until,
      messages: serialized.leaving?.messages ?? 0,
    };
  }

  tick(game: Game, now: number) {
    if (this.isTyping && this.isTyping.since + TYPING_TIMEOUT < now) {
      delete this.isTyping;
    }
    if (this.leaving) {
      // The time after a leave is the only limit: it closes even if the other is still talking.
      if (this.leaving.until < now) {
        this.closeAfterLeave(game, now, 'timedOut');
        return;
      }
      // Someone already let in (welcomed, or invited and on their way) still joins whoever is
      // there (town-hld.2); admitting them makes it a conversation again (group.ts admit).
      tickArrivals(game, now, this);
      return;
    }
    // Newcomers on their way in (town-a4x.8); a group goes by its own rules.
    tickArrivals(game, now, this);
    if (isGroup(this)) {
      this.tickGroup(game, now);
      return;
    }
    if (this.participants.size !== 2) {
      console.warn(`Conversation ${this.id} has ${this.participants.size} participants`);
      return;
    }
    const [playerId1, playerId2] = [...this.participants.keys()];
    const member1 = this.participants.get(playerId1)!;
    const member2 = this.participants.get(playerId2)!;

    const player1 = game.world.players.get(playerId1)!;
    const player2 = game.world.players.get(playerId2)!;

    // If the players are both in the "walkingOver" state and they're sufficiently close, transition both
    // of them to "participating" and stop their paths.
    if (member1.status.kind === 'walkingOver' && member2.status.kind === 'walkingOver') {
      if (closeEnough(player1, player2)) {
        console.log(`Starting conversation between ${player1.id} and ${player2.id}`);

        // First, stop the two players from moving.
        stopPlayer(player1);
        stopPlayer(player2);

        member1.status = { kind: 'participating', started: now };
        member2.status = { kind: 'participating', started: now };

        // Try to move the first player to grid point nearest the other player.
        const neighbors = (p: Point) => [
          { x: p.x + 1, y: p.y },
          { x: p.x - 1, y: p.y },
          { x: p.x, y: p.y + 1 },
          { x: p.x, y: p.y - 1 },
        ];
        const floorPos1 = { x: Math.floor(player1.position.x), y: Math.floor(player1.position.y) };
        const p1Candidates = neighbors(floorPos1).filter((p) => !blocked(game, now, p, player1.id));
        p1Candidates.sort((a, b) => distance(a, player2.position) - distance(b, player2.position));
        // Someone on a chair stays on it (town-7lw.1), and someone at work where they are: only one who stands beside them steps onto a cell.
        if (staysPut(player1) || staysPut(player2)) {
          for (const p of [player1, player2]) if (!staysPut(p)) stepOntoCell(game, now, p, this.id);
        } else if (p1Candidates.length > 0) {
          const p1Candidate = p1Candidates[0];

          // Try to move the second player to the grid point nearest the first player's
          // destination.
          const p2Candidates = neighbors(p1Candidate).filter(
            (p) => !blocked(game, now, p, player2.id),
          );
          p2Candidates.sort(
            (a, b) => distance(a, player2.position) - distance(b, player2.position),
          );
          if (p2Candidates.length > 0) {
            const p2Candidate = p2Candidates[0];
            movePlayer(game, now, player1, p1Candidate, true, this.id);
            movePlayer(game, now, player2, p2Candidate, true, this.id);
          }
        }
        // Both are told, with where they are put and who speaks first (the inviter).
        const invitee = this.creator === player1.id ? player2 : player1;
        const inviter = invitee === player1 ? player2 : player1;
        const spot = (p: Player) => p.pathfinding?.destination ?? p.position;
        game.recordEvent(
          {
            kind: 'talking',
            conversationId: this.id,
            inviter: inviter.id,
            invitee: invitee.id,
            inviterAt: spot(inviter),
            inviteeAt: spot(invitee),
          },
          [inviter.id, invitee.id],
        );
      }
    }

    // The inviter speaks first; if they say nothing for a while, the invitee is told they can
    // start (once per conversation).
    if (
      member1.status.kind === 'participating' &&
      member2.status.kind === 'participating' &&
      this.numMessages === 0 &&
      !this.nudged &&
      now - member1.status.started >= INVITER_QUIET_NUDGE
    ) {
      this.nudged = true;
      const invitee = this.creator === playerId1 ? playerId2 : playerId1;
      game.recordEvent(
        { kind: 'quiet', conversationId: this.id, inviter: this.creator, invitee },
        [invitee],
      );
    }

    // Nobody speaking (town-a6y): after a minute both are told, and after another it ends, so
    // two players never wait on each other for ever. Someone typing is not silence.
    if (
      member1.status.kind === 'participating' &&
      member2.status.kind === 'participating' &&
      !this.isTyping
    ) {
      const quietSince = Math.max(member1.status.started, this.lastMessage?.timestamp ?? 0);
      const quietFor = now - quietSince;
      if (quietFor >= QUIET_CONVERSATION_NUDGE + QUIET_CONVERSATION_END) {
        console.log(`Conversation ${this.id} ending: nobody spoke for ${quietFor} ms`);
        this.townSays(game, QUIET_END_TEXT);
        this.end(game, now, { reason: 'timedOut' });
        return;
      }
      if (quietFor >= QUIET_CONVERSATION_NUDGE && this.quietNudged !== quietSince) {
        this.quietNudged = quietSince;
        this.townSays(game, QUIET_NUDGE_TEXT);
      }
    }

    // Orient the two players towards each other if they're not moving.
    if (member1.status.kind === 'participating' && member2.status.kind === 'participating') {
      const v = normalize(vector(player1.position, player2.position));
      if (!player1.pathfinding && !keepsFacing(player1) && v) {
        player1.facing = v;
      }
      if (!player2.pathfinding && !keepsFacing(player2) && v) {
        player2.facing.dx = -v.dx;
        player2.facing.dy = -v.dy;
      }
    }
  }

  // A group (town-a4x.8): members stand where they are, facing its centre; the quiet rules are the
  // pair's, for the whole group, counted from when the first of them started talking (a newcomer
  // does not reset them).
  tickGroup(game: Game, now: number) {
    const memberships = [...this.participants.values()];
    const started = Math.min(
      ...memberships.map((m) => (m.status.kind === 'participating' ? m.status.started : now)),
    );
    if (!this.isTyping) {
      const quietSince = Math.max(started, this.lastMessage?.timestamp ?? 0);
      const quietFor = now - quietSince;
      if (quietFor >= QUIET_CONVERSATION_NUDGE + QUIET_CONVERSATION_END) {
        console.log(`Conversation ${this.id} ending: nobody spoke for ${quietFor} ms`);
        this.townSays(game, QUIET_END_TEXT);
        this.end(game, now, { reason: 'timedOut' });
        return;
      }
      if (quietFor >= QUIET_CONVERSATION_NUDGE && this.quietNudged !== quietSince) {
        this.quietNudged = quietSince;
        this.townSays(game, QUIET_NUDGE_TEXT);
      }
    }
    const centre = centreOf(game, this);
    for (const id of this.participants.keys()) {
      const p = game.world.players.get(id);
      const v = p && normalize(vector(p.position, centre));
      if (p && !p.pathfinding && !keepsFacing(p) && v) p.facing = v;
    }
  }

  // Drive a member in the "walkingOver" state towards the other participant: give up on the
  // conversation when nobody answered within INVITE_TIMEOUT or they have not met by `meetBy`,
  // stay put once close enough, and otherwise walk on the shortest walk between them (see
  // walkOverTo). Used by agents and, from the game loop, by players without an agent.
  tickWalkingOver(game: Game, now: number, player: Player) {
    const member = this.participants.get(player.id);
    if (!member || member.status.kind !== 'walkingOver') {
      return;
    }
    const otherPlayerId = [...this.participants.keys()].find((id) => id !== player.id);
    const otherPlayer = otherPlayerId && game.world.players.get(otherPlayerId);
    if (!otherPlayer) {
      return;
    }
    // Give up if nobody answered, or we didn't reach each other, in time.
    if ((this.meetBy ?? member.invited + INVITE_TIMEOUT) < now) {
      console.log(`${player.id} giving up on invite to ${otherPlayer.id}`);
      this.end(game, now, { reason: 'timedOut' });
      return;
    }

    // Don't keep moving around if we're near enough.
    if (closeEnough(player, otherPlayer)) {
      return;
    }
    // Someone on a chair waits for the answer there; an accept gets them up (town-7lw.1), unless the other comes to their table.
    if (player.seat && this.state()?.state !== 'accepted') {
      return;
    }
    // Someone at work, at a meal or at a table waits for it there, and then for the other to come.
    if (isComeTo(player)) return;

    // Keep moving towards the other player: a walk of the player's own goes on (an inviter's
    // while the invite waits; an accept cancels both players' walks).
    if (!player.pathfinding) {
      const destination = this.walkOverTo(game, player, otherPlayer);
      if (destination) {
        console.log(`${player.id} walking towards ${otherPlayer.id}...`, destination);
        movePlayer(game, now, player, destination, false, this.id);
      }
    }
  }

  // Where a player walking over heads next, on the shortest walk between the two (town-6wn).
  // After the accept both meet halfway, on cells next to each other; it is planned from the
  // inviter's side, so both take the same way round an obstacle. Before it, the inviter walks
  // towards the invitee: halfway when far, else next to them. To someone who goes on with their work or meal the other goes all the way.
  // Null when there is no way.
  walkOverTo(game: Game, player: Player, other: Player): Point | null {
    const standing = standingBut(game.world.players.values(), player.id, other.id);
    if (this.state()?.state === 'accepted') {
      if (isComeTo(other)) return walkBeside(game.worldMap, player.position, other.position, positionsBut(game.world.players.values(), player.id))?.spot ?? null;
      const inviter = this.creator === player.id ? player : other;
      const invitee = inviter === player ? other : player;
      const plan = meetingPlan(game.worldMap, inviter.position, invitee.position, standing);
      return plan && (player === inviter ? plan.inviter : plan.invitee);
    }
    const walk = shortestWalk(game.worldMap, player.position, other.position, standing);
    if (!walk || walk.length < 2) {
      return null;
    }
    const last = walk.length - 1;
    return last >= MIDPOINT_THRESHOLD ? walk[Math.floor(last / 2)] : walk[last - 1];
  }

  /** Whether a yes has been said and the two are not near enough to talk yet. */
  meetingApart(game: Game): boolean {
    const [a, b] = [...this.participants.keys()].map((id) => game.world.players.get(id));
    return this.state()?.state === 'accepted' && !!a && !!b && !closeEnough(a, b);
  }

  // Whether `player`, invited, and the inviter can walk to each other at all.
  canMeet(game: Game, player: Player) {
    const inviter = game.world.players.get(this.creator);
    return !inviter || !!meetingPlan(game.worldMap, inviter.position, player.position);
  }

  // Invite `invitee` (town-vfd). Pending invites never block: only being in a conversation does.
  // A player sends one invite at a time; with `force` a new one replaces it (withdrawing the old)
  // and is sent even while invites to the player are waiting. Inviting someone who has already
  // invited you accepts their invite instead (`crossed`). A player whose partner has left is free
  // to invite or be invited, which closes what is left of that conversation.
  static start(
    game: Game,
    now: number,
    player: Player,
    invitee: Player,
    force = false,
  ):
    | { conversationId: GameId<'conversations'>; crossed?: boolean; error?: undefined }
    | { conversationId?: undefined; error: string } {
    if (player.id === invitee.id) {
      throw new Error(`Can't invite yourself to a conversation`);
    }
    // On the way into a group (town-a4x.8): busy, as in a conversation.
    const joining = [player, invitee].find((p) => joiningOf(game, p.id));
    if (joining) {
      return { error: `Invite from ${player.id} to ${invitee.id} not sent: ${joining.id} is joining a conversation` };
    }
    // Nobody fainted invites or is invited (town-3xm.1); the player API says so first.
    const fainted = [player, invitee].find((p) => p.outCold);
    if (fainted) {
      const reason = `Invite from ${player.id} to ${invitee.id} not sent: ${fainted.id} is ${fainted.outCold}`;
      console.log(reason);
      return { error: reason };
    }
    const check = checkInvite([...game.world.conversations.values()], player.id, invitee.id, force);
    if (check.kind === 'crossed') {
      console.log(`${invitee.id} invited ${player.id} first: accepting that invite`);
      check.conversation.acceptInvite(game, now, player);
      return { conversationId: check.conversation.id, crossed: true };
    }
    if (check.kind !== 'ok') {
      const reason = `Invite from ${player.id} to ${invitee.id} not sent: ${check.kind}`;
      console.log(reason);
      return { error: reason };
    }
    check.replaces?.end(game, now, { reason: 'withdrawn', by: player.id });
    for (const p of [player, invitee]) {
      game.world.activeConversation(p.id)?.closeAfterLeave(game, now, 'invite', player.id);
    }
    const conversationId = game.allocId('conversations');
    console.log(`Creating conversation ${conversationId}`);
    game.world.conversations.set(
      conversationId,
      new Conversation({
        id: conversationId,
        created: now,
        creator: player.id,
        numMessages: 0,
        participants: [
          { playerId: player.id, invited: now, status: { kind: 'walkingOver' } },
          { playerId: invitee.id, invited: now, status: { kind: 'invited' } },
        ],
      }),
    );
    game.recordEvent(
      { kind: 'invited', conversationId, inviter: player.id, invitee: invitee.id },
      [invitee.id],
    );
    return { conversationId };
  }

  // A notice from the game to everyone in the conversation (see TOWN_VOICE). Not stored as a
  // message of the conversation: only told.
  townSays(game: Game, text: string) {
    game.recordEvent(
      { kind: 'message', conversationId: this.id, author: TOWN_VOICE, text },
      [...this.participants.keys()],
    );
  }

  setIsTyping(now: number, player: Player, messageUuid: string) {
    if (this.isTyping) {
      if (this.isTyping.playerId !== player.id) {
        throw new Error(`Player ${this.isTyping.playerId} is already typing in ${this.id}`);
      }
      return;
    }
    this.isTyping = { playerId: player.id, messageUuid, since: now };
  }

  // Accept: both players are now in this conversation, so every other pending invite to or from
  // either of them closes, recorded as `inConversation` by the player concerned (town-vfd), and
  // everyone in it is told, the accepting player too (town-10c).
  acceptInvite(game: Game, now: number, player: Player) {
    const member = this.participants.get(player.id);
    if (!member) {
      throw new Error(`Player ${player.id} not in conversation ${this.id}`);
    }
    if (member.status.kind !== 'invited') {
      throw new Error(
        `Invalid membership status for ${player.id}:${this.id}: ${JSON.stringify(member)}`,
      );
    }
    // They meet on the shortest walk between them, given the time that walk needs (town-6wn).
    // Two players who can't reach each other at all can't accept (the player API says so first).
    const inviter = game.world.players.get(this.creator);
    const plan = inviter && planMeeting(game.worldMap, inviter, player, game.world.players.values());
    // Someone on a chair gets up for it, unless the two can talk from where they are (town-7lw.1).
    if (plan && !(plan.ok && plan.here)) {
      // Nobody is got up from a game of draughts (town-7lw.2).
      const playing = mustStaySeated(game.world.draughts.values(), inviter.id, player.id);
      if (playing) throw new Error(`${playing} is playing draughts and can't walk over`);
      if (!plan.ok) throw new Error(`${player.id} can't meet ${inviter.id}: ${plan.reason}`);
      for (const p of [inviter, player]) if (p.id !== plan.keepsSeat) p.standUp(game);
    }
    this.meetBy = now + meetingTime(plan?.steps ?? 0);
    member.status = { kind: 'walkingOver' };
    // Both head for each other from where they are (town-f08): a walk either was on is
    // cancelled, since walking over only steers a player who isn't already walking. Built-in
    // agents too, as either side.
    for (const playerId of this.participants.keys()) {
      const p = game.world.players.get(playerId);
      if (p) {
        stopPlayer(p);
      }
    }
    game.recordEvent(
      { kind: 'accepted', conversationId: this.id, inviter: this.creator, invitee: player.id, ...(plan?.here ? { here: true } : {}), ...(plan?.goesOn.length ? { goesOn: plan.goesOn } : {}), ...(plan?.keepsSeat ? { keepsSeat: plan.keepsSeat } : {}) },
      [this.creator],
    );
    // An invite into a group waiting for their answer closes too (town-a4x.8).
    for (const playerId of this.participants.keys()) {
      for (const { conversation, arrival } of arrivalsOf(game, playerId)) {
        endArrival(game, now, conversation, arrival, 'inConversation', arrival.by && arrival.status === 'invited' ? [arrival.by] : [...conversation.participants.keys()]);
      }
    }
    for (const playerId of this.participants.keys()) {
      for (const other of [...game.world.conversations.values()]) {
        if (other.id !== this.id && other.participants.has(playerId)) {
          if (other.leaving) {
            other.closeAfterLeave(game, now, 'invite', player.id);
          } else if (other.state()?.state === 'invited') {
            // Everyone is told, the player accepting too (town-10c): which invites closed is
            // known only here, as an invite can arrive just before the accept is applied.
            other.end(game, now, { reason: 'inConversation', by: playerId }, []);
          }
        }
      }
    }
  }

  rejectInvite(game: Game, now: number, player: Player) {
    const member = this.participants.get(player.id);
    if (!member) {
      throw new Error(`Player ${player.id} not in conversation ${this.id}`);
    }
    if (member.status.kind !== 'invited') {
      throw new Error(
        `Rejecting invite in wrong membership state: ${this.id}:${player.id}: ${JSON.stringify(
          member,
        )}`,
      );
    }
    this.end(game, now, { reason: 'declined', by: player.id });
  }

  // The conversation's state, derived from both memberships (conversationState.ts).
  state() {
    return deriveConversationState({
      id: this.id,
      creator: this.creator,
      participants: [...this.participants.values()],
      leaving: this.leaving,
    });
  }

  // The conversation is over for a member (town-eno.2): it ends, or they leave it. They had a good
  // talk if they were talking in it and anyone, they included, spoke while they were: not after an
  // invite that came to nothing, nor after standing there in silence, nor if they died in it: they feel as
  // someone new to the town does (town-0jt.1). Returns whether they did.
  goodTalk(game: Game, id: GameId<'players'>): boolean {
    const status = this.participants.get(id)?.status;
    if (status?.kind !== 'participating' || !this.lastMessage || this.lastMessage.timestamp < status.started) return false;
    return !!game.world.players.get(id)?.feel('goodTalk');
  }

  // A member finished a meal (town-eno.25). Everyone talking here whose own last meal here was within SHARED_MEAL_WITHIN of
  // another's shared one with them: it starts afresh for whom this meal is among those, and they are told as it is with someone new.
  mealEaten(game: Game, eater: GameId<'players'>) {
    if (this.leaving || this.state()?.state !== 'talking') return;
    const at = game.world.clock?.time ?? 0;
    const mine = this.meals.find((m) => m.playerId === eater);
    if (mine) mine.at = at;
    else this.meals.push({ playerId: eater, at, told: [] });
    const here = [...this.participants.keys()].flatMap((id) => this.meals.find((m) => m.playerId === id) ?? []);
    for (const meal of here) {
      const others = here.filter((m) => m !== meal && Math.abs(m.at - meal.at) <= SHARED_MEAL_WITHIN).map((m) => m.playerId);
      if (!others.length || (meal.playerId !== eater && !others.includes(eater))) continue;
      const news = others.some((id) => !meal.told.includes(id));
      meal.told = [...new Set([...meal.told, ...others])];
      game.world.players.get(meal.playerId)?.sharedMeal(others.map((id) => playerName(game.playerDescriptions, id)), news);
    }
  }

  // End the conversation: record how far it got, why and by whom (archived from this record by
  // Game.saveDiff), and take it out of the live world. The live world only holds live
  // conversations. Everyone in it is told, except the players who caused it (`causedBy`, by
  // default the one who ended it).
  end(
    game: Game,
    now: number,
    ending: ConversationEnding,
    causedBy: string[] = ending.by ? [ending.by] : [],
  ) {
    const derived = this.state();
    const talked = [...this.participants.keys()].filter((id) => !(ending.reason === 'died' && ending.by === id) && this.goodTalk(game, id));
    // Newcomers on their way in are told it ended (town-a4x.8).
    endAllArrivals(game, now, this);
    const told = [...this.participants.keys()];
    if (this.leaving) {
      told.push(this.leaving.leaver);
    }
    // Archived with everyone who was in it; told to those still in it.
    const players = [...told, ...this.formerMembers.filter((id) => !told.includes(id))];
    const to = told.filter((p) => !causedBy.includes(p));
    // This event tells of their good talk too (town-eno.5); one who is not told it is over, having
    // ended it or left before, gets an event of their own (Player.settleMood).
    const goodTalkFor = talked.filter((id) => to.includes(id));
    for (const id of goodTalkFor) game.world.players.get(id)?.tellsOf('goodTalk');
    game.recordEvent(
      {
        kind: 'ended',
        conversationId: this.id,
        creator: this.creator,
        participants: players,
        members: told,
        reached: derived?.state ?? 'invited',
        reason: ending.reason,
        ...(ending.by ? { by: ending.by } : {}),
        ...(ending.afterLeave ? { afterLeave: ending.afterLeave } : {}),
        ...(this.grown ? { group: true } : {}),
        ...(goodTalkFor.length ? { goodTalkFor } : {}),
      },
      to,
    );
    delete this.isTyping;
    game.endedConversations.push({
      id: this.id,
      creator: this.creator,
      created: this.created,
      ended: now,
      lastMessage: this.lastMessage,
      numMessages: this.numMessages,
      participants: players,
      // An invalid combination (logged above) still gets archived; how far it got is unknown,
      // and "invited" is the least that happened.
      reached: derived?.state ?? 'invited',
      endReason: ending.reason,
      ...(ending.by ? { endedBy: parseGameId('players', ending.by) } : {}),
      ...(ending.afterLeave ? { afterLeave: ending.afterLeave } : {}),
    });
    for (const playerId of players) {
      const agent = [...game.world.agents.values()].find((a) => a.playerId === playerId);
      if (agent) {
        agent.lastConversation = now;
        agent.toRemember = this.id;
      }
      // A walk to meet the partner stops here, so it never ends later as a walk of their own.
      const player = game.world.players.get(playerId);
      if (player?.pathfinding?.meeting === this.id) {
        stopPlayer(player);
      }
      // The invite and the talk it led to are over (town-a4x.4).
      if (player?.commitment?.kind === 'invite') {
        const stillGoing = [...game.world.conversations.values()].some(
          (c) => c.id !== this.id && c.participants.has(playerId) && (c.creator === playerId || c.state()?.state !== 'invited'),
        );
        if (!stillGoing) delete player.commitment;
      }
    }
    game.world.conversations.delete(this.id);
  }

  // After a player left while talking, the other is done too: it ends as left by the leaver.
  // The leaver is not told, nor `actor` (the player whose own action closed it).
  closeAfterLeave(game: Game, now: number, closed: AfterLeave['closed'], actor?: string) {
    if (!this.leaving) {
      return;
    }
    const { leaver, messages } = this.leaving;
    this.end(game, now, { reason: 'left', by: leaver, afterLeave: { messages, closed } }, [
      leaver,
      ...(actor ? [actor] : []),
    ]);
  }

  // A player leaves (or answers no). What that means depends on how far the conversation got:
  // declining or withdrawing an invite, leaving after accepting, or leaving while talking, which
  // frees the leaver at once while the other can still reply for a short time (LEAVE_WINDOW).
  leave(game: Game, now: number, player: Player) {
    if (this.leaving) {
      if (!this.participants.has(player.id)) {
        throw new Error(`${player.id} already left ${this.id}`);
      }
      this.closeAfterLeave(game, now, 'left', player.id);
      return;
    }
    const member = this.participants.get(player.id);
    if (!member) {
      throw new Error(`Couldn't find membership for ${this.id}:${player.id}`);
    }
    const derived = this.state();
    if (derived?.state === 'invited') {
      const inviter = derived.inviter === player.id;
      this.end(game, now, { reason: inviter ? 'withdrawn' : 'declined', by: player.id });
      return;
    }
    // From three or more, the leaver goes and the rest go on (town-a4x.8). Down to two, whether
    // it ever grew or not, one rule (town-hld.38): the other can still reply for a short time.
    if (derived?.state === 'talking' && this.participants.size > 2) {
      dropMember(game, now, this, player, 'left');
      return;
    }
    const other = [...this.participants.keys()].find((id) => id !== player.id);
    if (derived?.state === 'talking' && other && game.world.players.has(other)) {
      // Nobody new joins a conversation that is closing; someone already let in still does
      // (town-hld.2), and talks with whoever is there.
      for (const arrival of [...this.arrivals]) {
        if (!letIn(arrival)) {
          endArrival(game, now, this, arrival, 'ended', arrival.via === 'invite' && arrival.by ? [arrival.by] : []);
        }
      }
      // The leaver is free now; the other can still reply for a short time.
      this.goodTalk(game, player.id);
      this.participants.delete(player.id);
      if (this.isTyping?.playerId === player.id) {
        delete this.isTyping;
      }
      this.leaving = { leaver: player.id, since: now, until: now + LEAVE_WINDOW, messages: 0 };
      game.recordEvent(
        {
          kind: 'partnerLeft',
          conversationId: this.id,
          leaver: player.id,
          remaining: other,
          until: this.leaving.until,
        },
        [other],
      );
      const agent = [...game.world.agents.values()].find((a) => a.playerId === player.id);
      if (agent) {
        agent.lastConversation = now;
      }
      return;
    }
    this.end(game, now, { reason: 'left', by: player.id });
  }

  // A member fell asleep, died, went through a door (`left`) or left the town (town-a4x.8): a group of three or more goes
  // on without them; otherwise it ends, with that reason.
  memberGone(game: Game, now: number, player: Player, reason: MemberGoneReason) {
    if (this.participants.size > 2 && this.state()?.state === 'talking') {
      dropMember(game, now, this, player, reason);
      return;
    }
    if (reason === 'removed') this.remove(game, now, player);
    else if (reason === 'left' && this.leaving) this.closeAfterLeave(game, now, 'left', player.id);
    else this.end(game, now, { reason, by: player.id });
  }

  // Someone in it was moved, not of their own doing, as something was put up where they stood or taken down around them:
  // if none of the others is next to them any more it is over for them, and they are told so as well.
  memberMoved(game: Game, now: number, player: Player) {
    const others = [...this.participants.keys()].filter((id) => id !== player.id).map((id) => game.world.players.get(id));
    if (this.state()?.state !== 'talking' || !others.length || others.some((other) => other && closeEnough(player, other))) return;
    if (others.length > 1) this.memberGone(game, now, player, 'left');
    else this.end(game, now, { reason: 'left', by: player.id }, []);
  }

  // A player on their way in fainted or left the town: they don't join.
  arrivalGone(game: Game, now: number, id: GameId<'players'>, reason: 'fainted' | 'asleep' | 'removed' | 'withdrawn' | 'died') {
    const arrival = this.arrivals.find((a) => a.playerId === id);
    if (arrival) endArrival(game, now, this, arrival, reason, [...this.participants.keys()], true);
  }

  // A player left the town: nobody can reply any more.
  remove(game: Game, now: number, player: Player) {
    if (this.participants.size > 2 && this.state()?.state === 'talking') {
      dropMember(game, now, this, player, 'removed');
      return;
    }
    if (this.leaving && this.participants.has(player.id)) {
      this.closeAfterLeave(game, now, 'removed', player.id);
      return;
    }
    this.end(game, now, { reason: 'removed', by: player.id });
  }

  // A message was stored and is now counted. After a leave, the other's messages still reach the
  // leaver; only the time limit, their own leave or an invite closes it.
  messageSent(game: Game, now: number, playerId: GameId<'players'>, timestamp: number) {
    if (this.isTyping && this.isTyping.playerId === playerId) {
      delete this.isTyping;
    }
    this.lastMessage = { author: playerId, timestamp };
    this.numMessages++;
    // Social (town-a4x.1): the author and every member are credited; the town's own messages never
    // come through here, nor does someone who has left.
    for (const memberId of new Set([playerId, ...this.participants.keys()])) {
      const social = game.world.players.get(memberId)?.social;
      if (social) creditMessage(social);
    }
    if (this.leaving && this.participants.has(playerId)) {
      this.leaving.messages++;
    }
  }

  serialize(): SerializedConversation {
    const { id, creator, created, isTyping, lastMessage, numMessages, leaving, nudged } = this;
    const { quietNudged, meetBy } = this;
    return {
      id,
      creator,
      created,
      isTyping,
      lastMessage,
      numMessages,
      participants: serializeMap(this.participants),
      ...(leaving ? { leaving } : {}),
      ...(nudged ? { nudged } : {}),
      ...(quietNudged !== undefined ? { quietNudged } : {}),
      ...(meetBy !== undefined ? { meetBy } : {}),
      ...(this.arrivals.length ? { arrivals: this.arrivals } : {}),
      ...(this.grown ? { grown: true } : {}),
      ...(this.formerMembers.length ? { formerMembers: this.formerMembers } : {}),
      ...(this.meals.length ? { meals: this.meals } : {}),
    };
  }
}

export const serializedConversation = {
  id: conversationId,
  creator: playerId,
  created: v.number(),
  isTyping: v.optional(
    v.object({
      playerId,
      messageUuid: v.string(),
      since: v.number(),
    }),
  ),
  lastMessage: v.optional(
    v.object({
      author: playerId,
      timestamp: v.number(),
    }),
  ),
  numMessages: v.number(),
  participants: v.array(v.object(serializedConversationMembership)),
  leaving: v.optional(
    v.object({
      leaver: playerId,
      since: v.number(),
      until: v.number(),
      messages: v.number(),
    }),
  ),
  nudged: v.optional(v.boolean()),
  quietNudged: v.optional(v.number()),
  meetBy: v.optional(v.number()),
  // Groups (town-a4x.8).
  arrivals: v.optional(v.array(v.object(serializedArrival))),
  grown: v.optional(v.boolean()),
  formerMembers: v.optional(v.array(playerId)),
  // Meals finished while talking here (town-eno.25).
  meals: v.optional(v.array(v.object({ playerId, at: v.number(), told: v.array(playerId) }))),
  // Older name of `leaving`, read when loading a world saved by an older version; never written.
  lastWord: v.optional(
    v.object({
      leaver: playerId,
      since: v.number(),
      until: v.number(),
    }),
  ),
};
export type SerializedConversation = ObjectType<typeof serializedConversation>;

// An ended conversation as recorded at the moment it ended; Game.saveDiff archives it.
export const endedConversationFields = {
  id: conversationId,
  creator: playerId,
  created: v.number(),
  ended: v.number(),
  lastMessage: serializedConversation.lastMessage,
  numMessages: v.number(),
  // Everyone in it: both players, including one who left first while the other could still
  // reply; for a group (town-a4x.8), members who left while it went on too.
  participants: v.array(playerId),
  // How far it got, why it ended, and who ended it (absent for a time-out).
  reached: conversationStateValidator,
  endReason: endReasonValidator,
  endedBy: v.optional(playerId),
  // When a player left while talking: what the other did before it closed.
  afterLeave: v.optional(afterLeaveValidator),
};
export type EndedConversation = ObjectType<typeof endedConversationFields>;

function groupInput(game: Game, args: { playerId: string; conversationId: string }) {
  const player = game.world.players.get(parseGameId('players', args.playerId));
  if (!player) throw new Error(`Invalid player ID ${args.playerId}`);
  const conversation = game.world.conversations.get(parseGameId('conversations', args.conversationId));
  if (!conversation) throw new Error(`Invalid conversation ID ${args.conversationId}`);
  return { player, conversation };
}

export const conversationInputs = {
  // Start a conversation, inviting the specified player.
  // Conversations can only have two participants for now,
  // so we don't have a separate "invite" input.
  // `force`: send it even while invites to the player are waiting, and replace the player's own
  // pending invite (town-vfd). Inviting someone who invited you first accepts their invite.
  startConversation: inputHandler({
    args: {
      playerId,
      invitee: playerId,
      force: v.optional(v.boolean()),
      // Who was invited as the player is told it, and their reason (town-a4x.4).
      label: v.optional(v.string()),
      because: v.optional(v.string()),
    },
    handler: (game: Game, now: number, args): GameId<'conversations'> => {
      const playerId = parseGameId('players', args.playerId);
      const player = game.world.players.get(playerId);
      if (!player) {
        throw new Error(`Invalid player ID: ${playerId}`);
      }
      const inviteeId = parseGameId('players', args.invitee);
      const invitee = game.world.players.get(inviteeId);
      if (!invitee) {
        throw new Error(`Invalid player ID: ${inviteeId}`);
      }
      console.log(`Starting ${playerId} ${inviteeId}...`);
      const { conversationId, error } = Conversation.start(game, now, player, invitee, !!args.force);
      if (!conversationId) {
        // TODO: pass it back to the client for them to show an error.
        throw new Error(error);
      }
      // Someone who goes on with their work or meal does so for the reason they gave for that.
      if (!goesOnWith(player)) player.commitment = {
        kind: 'invite',
        since: now,
        ...(args.label ? { label: args.label } : {}),
        ...(args.because ? { because: args.because } : {}),
      };
      return conversationId;
    },
  }),

  startTyping: inputHandler({
    args: {
      playerId,
      conversationId,
      messageUuid: v.string(),
    },
    handler: (game: Game, now: number, args): null => {
      const playerId = parseGameId('players', args.playerId);
      const player = game.world.players.get(playerId);
      if (!player) {
        throw new Error(`Invalid player ID: ${playerId}`);
      }
      const conversationId = parseGameId('conversations', args.conversationId);
      const conversation = game.world.conversations.get(conversationId);
      if (!conversation) {
        throw new Error(`Invalid conversation ID: ${conversationId}`);
      }
      if (conversation.isTyping && conversation.isTyping.playerId !== playerId) {
        throw new Error(
          `Player ${conversation.isTyping.playerId} is already typing in ${conversationId}`,
        );
      }
      conversation.isTyping = { playerId, messageUuid: args.messageUuid, since: now };
      return null;
    },
  }),

  finishSendingMessage: inputHandler({
    args: {
      playerId,
      conversationId,
      timestamp: v.number(),
    },
    handler: (game: Game, now: number, args): null => {
      const playerId = parseGameId('players', args.playerId);
      const conversationId = parseGameId('conversations', args.conversationId);
      const conversation = game.world.conversations.get(conversationId);
      if (!conversation) {
        // It ended in this step, before this input was processed. The message is stored and
        // the archive counts stored messages, so nothing is lost.
        console.log(`Message for ${conversationId} arrived after it ended`);
        return null;
      }
      conversation.messageSent(game, now, playerId, args.timestamp);
      return null;
    },
  }),

  // Accept an invite to a conversation, which puts the
  // player in the "walkingOver" state until they're close
  // enough to the other participant.
  acceptInvite: inputHandler({
    args: {
      playerId,
      conversationId,
    },
    handler: (game: Game, now: number, args): null => {
      const playerId = parseGameId('players', args.playerId);
      const player = game.world.players.get(playerId);
      if (!player) {
        throw new Error(`Invalid player ID ${playerId}`);
      }
      const conversationId = parseGameId('conversations', args.conversationId);
      const conversation = game.world.conversations.get(conversationId);
      if (!conversation) {
        throw new Error(`Invalid conversation ID ${conversationId}`);
      }
      // Both stop their own walks, so the game loop walks them towards each other.
      conversation.acceptInvite(game, now, player);
      return null;
    },
  }),

  // Reject the invite. Eventually we might add a message
  // that explains why!
  rejectInvite: inputHandler({
    args: {
      playerId,
      conversationId,
    },
    handler: (game: Game, now: number, args): null => {
      const playerId = parseGameId('players', args.playerId);
      const player = game.world.players.get(playerId);
      if (!player) {
        throw new Error(`Invalid player ID ${playerId}`);
      }
      const conversationId = parseGameId('conversations', args.conversationId);
      const conversation = game.world.conversations.get(conversationId);
      if (!conversation) {
        throw new Error(`Invalid conversation ID ${conversationId}`);
      }
      conversation.rejectInvite(game, now, player);
      return null;
    },
  }),
  // Groups (town-a4x.8, group.ts). The player API has checked every CLI's contract and that no
  // built-in character is involved; the engine checks the rest.
  joinIn: inputHandler({
    args: { playerId, conversationId, label: v.optional(v.string()), because: v.optional(v.string()) },
    handler: (game: Game, now: number, args): null => {
      const { player, conversation } = groupInput(game, args);
      startJoin(game, now, conversation, player, args.label);
      if (args.because && player.commitment) player.commitment.because = args.because;
      return null;
    },
  }),
  welcome: inputHandler({
    args: { playerId, conversationId, joiner: playerId },
    handler: (game: Game, now: number, args): null => {
      const { player, conversation } = groupInput(game, args);
      welcome(game, now, conversation, player, parseGameId('players', args.joiner));
      return null;
    },
  }),
  inviteToGroup: inputHandler({
    args: { playerId, conversationId, invitee: playerId },
    handler: (game: Game, now: number, args): null => {
      const { player, conversation } = groupInput(game, args);
      const invitee = game.world.players.get(parseGameId('players', args.invitee));
      if (!invitee) throw new Error(`Invalid player ID ${args.invitee}`);
      if (invitee.outCold) throw new Error(`${invitee.id} is ${invitee.outCold}`);
      inviteToGroup(game, now, conversation, player, invitee);
      return null;
    },
  }),
  answerGroupInvite: inputHandler({
    args: { playerId, conversationId, accept: v.boolean() },
    handler: (game: Game, now: number, args): null => {
      const { player, conversation } = groupInput(game, args);
      if (args.accept) acceptGroupInvite(game, now, conversation, player);
      else declineGroupInvite(game, now, conversation, player);
      return null;
    },
  }),

  // Leave a conversation, optionally with a parting message. The message and the leave happen in
  // this one input: the message is stored in the same save as the leave (Game.saveDiff), so the
  // partner sees both at once. Returns whether the message was delivered.
  leaveConversation: inputHandler({
    args: {
      playerId,
      conversationId,
      message: v.optional(v.object({ text: v.string(), messageUuid: v.string() })),
    },
    handler: (game: Game, now: number, args): boolean => {
      const playerId = parseGameId('players', args.playerId);
      const player = game.world.players.get(playerId);
      if (!player) {
        throw new Error(`Invalid player ID ${playerId}`);
      }
      const conversationId = parseGameId('conversations', args.conversationId);
      const conversation = game.world.conversations.get(conversationId);
      // On the way into a group (town-a4x.8): leaving stops that.
      if (conversation && !conversation.participants.has(playerId) && conversation.arrivals.some((a) => a.playerId === playerId)) {
        withdrawArrival(game, now, conversation, player);
        return false;
      }
      if (!conversation) {
        if (args.message) {
          // It ended before this input was processed: nothing to leave, and nobody to tell.
          console.log(`Leave with a message for ${conversationId} arrived after it ended`);
          return false;
        }
        throw new Error(`Invalid conversation ID ${conversationId}`);
      }
      let delivered = false;
      if (args.message && conversation.state()?.state === 'talking' && conversation.participants.has(playerId)) {
        game.newMessages.push({
          conversationId,
          author: playerId,
          text: args.message.text,
          messageUuid: args.message.messageUuid,
        });
        game.events.push(
          ...messageEvents(
            {
              id: conversationId,
              participants: [...conversation.participants.keys()],
              leaver: conversation.leaving?.leaver,
            },
            playerId,
            args.message.text,
            game.world.players.values(),
          ),
        );
        conversation.messageSent(game, now, playerId, now);
        delivered = true;
      }
      conversation.leave(game, now, player);
      return delivered;
    },
  }),
};
