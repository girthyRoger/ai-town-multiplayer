import { ObjectType, v } from 'convex/values';
import { Conversation, serializedConversation } from './conversation';
import { Player, serializedPlayer } from './player';
import { Agent, serializedAgent } from './agent';
import { GameId, parseGameId, playerId } from './ids';
import { parseMap } from '../util/object';
import { sortConversations } from './conversationState';

export const historicalLocations = v.array(
  v.object({
    playerId,
    location: v.bytes(),
  }),
);

export const serializedWorld = {
  nextId: v.number(),
  conversations: v.array(v.object(serializedConversation)),
  players: v.array(v.object(serializedPlayer)),
  agents: v.array(v.object(serializedAgent)),
  historicalLocations: v.optional(historicalLocations),
};
export type SerializedWorld = ObjectType<typeof serializedWorld>;

export class World {
  nextId: number;
  conversations: Map<GameId<'conversations'>, Conversation>;
  players: Map<GameId<'players'>, Player>;
  agents: Map<GameId<'agents'>, Agent>;
  historicalLocations?: Map<GameId<'players'>, ArrayBuffer>;

  constructor(serialized: SerializedWorld) {
    const { nextId, historicalLocations } = serialized;

    this.nextId = nextId;
    this.conversations = parseMap(serialized.conversations, Conversation, (c) => c.id);
    this.players = parseMap(serialized.players, Player, (p) => p.id);
    this.agents = parseMap(serialized.agents, Agent, (a) => a.id);

    if (historicalLocations) {
      this.historicalLocations = new Map();
      for (const { playerId, location } of historicalLocations) {
        this.historicalLocations.set(parseGameId('players', playerId), location);
      }
    }
  }

  // A player's live conversations sorted out: the one they are in (accepted or talking), their
  // own pending invite, and the invites waiting for their answer (town-vfd).
  playerConversations(playerId: GameId<'players'>) {
    return sortConversations(this.conversations.values(), playerId);
  }

  activeConversation(playerId: GameId<'players'>): Conversation | undefined {
    return this.playerConversations(playerId).active;
  }

  // The one conversation to show for a player: the one they are in, else their own invite, else
  // the oldest invite to them.
  playerConversation(player: Player): Conversation | undefined {
    const { active, outgoing, incoming } = this.playerConversations(player.id);
    return active ?? outgoing ?? incoming[0];
  }

  // The conversation a player is being walked in: towards the player they invited, or (after
  // accepting) towards each other. At most one: a player has one invite of their own, and none
  // once in a conversation.
  walkingConversation(player: Player): Conversation | undefined {
    return [...this.conversations.values()].find(
      (c) => c.participants.get(player.id)?.status.kind === 'walkingOver',
    );
  }

  serialize(): SerializedWorld {
    return {
      nextId: this.nextId,
      conversations: [...this.conversations.values()].map((c) => c.serialize()),
      players: [...this.players.values()].map((p) => p.serialize()),
      agents: [...this.agents.values()].map((a) => a.serialize()),
      historicalLocations:
        this.historicalLocations &&
        [...this.historicalLocations.entries()].map(([playerId, location]) => ({
          playerId,
          location,
        })),
    };
  }
}
