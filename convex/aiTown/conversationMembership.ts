import { ObjectType, v } from 'convex/values';
import { GameId, parseGameId, playerId } from './ids';

export const serializedConversationMembership = {
  playerId,
  invited: v.number(),
  status: v.union(
    v.object({ kind: v.literal('invited') }),
    v.object({ kind: v.literal('walkingOver') }),
    v.object({ kind: v.literal('participating'), started: v.number() }),
  ),
  // A member who joined in: who welcomed them (town-hld.39).
  welcomedBy: v.optional(playerId),
};
export type SerializedConversationMembership = ObjectType<typeof serializedConversationMembership>;

export class ConversationMembership {
  playerId: GameId<'players'>;
  invited: number;
  status:
    | { kind: 'invited' }
    | { kind: 'walkingOver' }
    | { kind: 'participating'; started: number };
  welcomedBy?: GameId<'players'>;

  constructor(serialized: SerializedConversationMembership) {
    const { playerId, invited, status } = serialized;
    this.playerId = parseGameId('players', playerId);
    this.invited = invited;
    this.status = status;
    if (serialized.welcomedBy) this.welcomedBy = parseGameId('players', serialized.welcomedBy);
  }

  serialize(): SerializedConversationMembership {
    const { playerId, invited, status } = this;
    return {
      playerId,
      invited,
      status,
      ...(this.welcomedBy ? { welcomedBy: this.welcomedBy } : {}),
    };
  }
}
