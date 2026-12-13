import { ObjectType, v } from 'convex/values';
import { GameId, parseGameId } from './ids';
import { conversationId, playerId } from './ids';
import { Player } from './player';
import { inputHandler } from './inputHandler';

import {
  TYPING_TIMEOUT,
  CONVERSATION_DISTANCE,
  INVITE_TIMEOUT,
  LAST_WORD_TIMEOUT,
  MIDPOINT_THRESHOLD,
} from '../constants';
import { distance, normalize, vector } from '../util/geometry';
import { Point } from '../util/types';
import { Game } from './game';
import { stopPlayer, blocked, movePlayer } from './movement';
import { ConversationMembership, serializedConversationMembership } from './conversationMembership';
import { parseMap, serializeMap } from '../util/object';
import {
  ConversationEnding,
  conversationStateValidator,
  deriveConversationState,
  endReasonValidator,
  lastWordOutcomeValidator,
} from './conversationState';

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
  // The last-word window: `leaver` left while talking and is no longer a participant; the
  // remaining participant (the respondent) may send one message until `until`.
  lastWord?: {
    leaver: GameId<'players'>;
    since: number;
    until: number;
  };

  constructor(serialized: SerializedConversation) {
    const { id, creator, created, isTyping, lastMessage, numMessages, participants, lastWord } =
      serialized;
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
    this.lastWord = lastWord && {
      leaver: parseGameId('players', lastWord.leaver),
      since: lastWord.since,
      until: lastWord.until,
    };
  }

  tick(game: Game, now: number) {
    if (this.isTyping && this.isTyping.since + TYPING_TIMEOUT < now) {
      delete this.isTyping;
    }
    if (this.lastWord) {
      // The respondent said nothing in time: it ends anyway.
      if (this.lastWord.until < now) {
        this.end(game, now, { reason: 'left', by: this.lastWord.leaver, lastWordOutcome: 'timedOut' });
      }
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

    const playerDistance = distance(player1?.position, player2?.position);

    // If the players are both in the "walkingOver" state and they're sufficiently close, transition both
    // of them to "participating" and stop their paths.
    if (member1.status.kind === 'walkingOver' && member2.status.kind === 'walkingOver') {
      if (playerDistance < CONVERSATION_DISTANCE) {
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
        if (p1Candidates.length > 0) {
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
            movePlayer(game, now, player1, p1Candidate, true);
            movePlayer(game, now, player2, p2Candidate, true);
          }
        }
      }
    }

    // Orient the two players towards each other if they're not moving.
    if (member1.status.kind === 'participating' && member2.status.kind === 'participating') {
      const v = normalize(vector(player1.position, player2.position));
      if (!player1.pathfinding && v) {
        player1.facing = v;
      }
      if (!player2.pathfinding && v) {
        player2.facing.dx = -v.dx;
        player2.facing.dy = -v.dy;
      }
    }
  }

  // Drive a member in the "walkingOver" state towards the other participant: give up
  // on the conversation after INVITE_TIMEOUT, stay put once close enough, and otherwise
  // path towards the other player (or the midpoint between the two when far apart).
  // Used by agents and, from the game loop, by players without an agent.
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
    if (member.invited + INVITE_TIMEOUT < now) {
      console.log(`${player.id} giving up on invite to ${otherPlayer.id}`);
      this.end(game, now, { reason: 'timedOut' });
      return;
    }

    // Don't keep moving around if we're near enough.
    const playerDistance = distance(player.position, otherPlayer.position);
    if (playerDistance < CONVERSATION_DISTANCE) {
      return;
    }

    // Keep moving towards the other player.
    // If we're close enough to the player, just walk to them directly.
    if (!player.pathfinding) {
      let destination;
      if (playerDistance < MIDPOINT_THRESHOLD) {
        destination = {
          x: Math.floor(otherPlayer.position.x),
          y: Math.floor(otherPlayer.position.y),
        };
      } else {
        destination = {
          x: Math.floor((player.position.x + otherPlayer.position.x) / 2),
          y: Math.floor((player.position.y + otherPlayer.position.y) / 2),
        };
      }
      console.log(`${player.id} walking towards ${otherPlayer.id}...`, destination);
      movePlayer(game, now, player, destination);
    }
  }

  static start(game: Game, now: number, player: Player, invitee: Player) {
    if (player.id === invitee.id) {
      throw new Error(`Can't invite yourself to a conversation`);
    }
    // Each player has at most one invite or conversation. When two players invite each other
    // at once, the first invite processed stands and the second is refused here.
    if ([...game.world.conversations.values()].find((c) => c.participants.has(player.id))) {
      const reason = `Player ${player.id} already has an invite or conversation`;
      console.log(reason);
      return { error: reason };
    }
    if ([...game.world.conversations.values()].find((c) => c.participants.has(invitee.id))) {
      const reason = `Player ${invitee.id} already has an invite or conversation`;
      console.log(reason);
      return { error: reason };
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
    return { conversationId };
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

  acceptInvite(game: Game, player: Player) {
    const member = this.participants.get(player.id);
    if (!member) {
      throw new Error(`Player ${player.id} not in conversation ${this.id}`);
    }
    if (member.status.kind !== 'invited') {
      throw new Error(
        `Invalid membership status for ${player.id}:${this.id}: ${JSON.stringify(member)}`,
      );
    }
    member.status = { kind: 'walkingOver' };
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
      lastWord: this.lastWord,
    });
  }

  // End the conversation: record how far it got, why and by whom (archived from this record by
  // Game.saveDiff), and take it out of the live world. The live world only holds live
  // conversations.
  end(game: Game, now: number, ending: ConversationEnding) {
    const derived = this.state();
    const players = [...this.participants.keys()];
    if (this.lastWord) {
      players.push(this.lastWord.leaver);
    }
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
      ...(ending.lastWordOutcome ? { lastWordOutcome: ending.lastWordOutcome } : {}),
    });
    for (const playerId of players) {
      const agent = [...game.world.agents.values()].find((a) => a.playerId === playerId);
      if (agent) {
        agent.lastConversation = now;
        agent.toRemember = this.id;
      }
    }
    game.world.conversations.delete(this.id);
  }

  // A player leaves (or answers no). What that means depends on how far the conversation got:
  // declining or withdrawing an invite, leaving after accepting, or leaving while talking, which
  // frees the leaver at once and gives the other player the last word.
  leave(game: Game, now: number, player: Player) {
    if (this.lastWord) {
      if (!this.participants.has(player.id)) {
        throw new Error(`${player.id} already left ${this.id}`);
      }
      // The respondent leaves instead of using the last word.
      this.end(game, now, { reason: 'left', by: this.lastWord.leaver, lastWordOutcome: 'left' });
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
    const other = [...this.participants.keys()].find((id) => id !== player.id);
    if (derived?.state === 'talking' && other && game.world.players.has(other)) {
      // The leaver is free now; the other player has the last word.
      this.participants.delete(player.id);
      if (this.isTyping?.playerId === player.id) {
        delete this.isTyping;
      }
      this.lastWord = { leaver: player.id, since: now, until: now + LAST_WORD_TIMEOUT };
      const agent = [...game.world.agents.values()].find((a) => a.playerId === player.id);
      if (agent) {
        agent.lastConversation = now;
      }
      return;
    }
    this.end(game, now, { reason: 'left', by: player.id });
  }

  // A player left the town: no last word for anyone.
  remove(game: Game, now: number, player: Player) {
    if (this.lastWord && this.participants.has(player.id)) {
      this.end(game, now, { reason: 'left', by: this.lastWord.leaver, lastWordOutcome: 'left' });
      return;
    }
    this.end(game, now, { reason: 'removed', by: player.id });
  }

  // A message was stored and is now counted. In the last-word window the respondent's message
  // is the last word, and ends the conversation.
  messageSent(game: Game, now: number, playerId: GameId<'players'>, timestamp: number) {
    if (this.isTyping && this.isTyping.playerId === playerId) {
      delete this.isTyping;
    }
    this.lastMessage = { author: playerId, timestamp };
    this.numMessages++;
    if (this.lastWord && this.participants.has(playerId)) {
      this.end(game, now, { reason: 'left', by: this.lastWord.leaver, lastWordOutcome: 'said' });
    }
  }

  serialize(): SerializedConversation {
    const { id, creator, created, isTyping, lastMessage, numMessages, lastWord } = this;
    return {
      id,
      creator,
      created,
      isTyping,
      lastMessage,
      numMessages,
      participants: serializeMap(this.participants),
      ...(lastWord ? { lastWord } : {}),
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
  // Both players, including one who left first and gave the other the last word.
  participants: v.array(playerId),
  // How far it got, why it ended, and who ended it (absent for a time-out).
  reached: conversationStateValidator,
  endReason: endReasonValidator,
  endedBy: v.optional(playerId),
  lastWordOutcome: v.optional(lastWordOutcomeValidator),
};
export type EndedConversation = ObjectType<typeof endedConversationFields>;

export const conversationInputs = {
  // Start a conversation, inviting the specified player.
  // Conversations can only have two participants for now,
  // so we don't have a separate "invite" input.
  startConversation: inputHandler({
    args: {
      playerId,
      invitee: playerId,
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
      const { conversationId, error } = Conversation.start(game, now, player, invitee);
      if (!conversationId) {
        // TODO: pass it back to the client for them to show an error.
        throw new Error(error);
      }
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
      conversation.acceptInvite(game, player);
      // Stop moving so the game loop can start walking us towards the other player.
      stopPlayer(player);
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
  // Leave a conversation.
  leaveConversation: inputHandler({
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
      conversation.leave(game, now, player);
      return null;
    },
  }),
};
