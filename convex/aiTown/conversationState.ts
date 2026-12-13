// The one place a conversation's state is derived (town-1oq). The engine keeps a membership per
// player (invited / walkingOver / participating); players are told one of four states, the same
// for both sides:
//
//   invited   the inviter asked, the invitee has not answered yet (a pending invite, not yet a
//             conversation); the invitee's move
//   accepted  both agreed and are walking to each other
//   talking   both are next to each other and can speak; includes the short time after one of
//             them left, while the other can still reply (`leaving`)
//   ended     recorded in the archive with how far it got, why, and by whom (see ConversationEnding)
//
// Anything else is an engine bug: it is logged, not guessed.
import { Infer, v } from 'convex/values';

export type ConversationState = 'invited' | 'accepted' | 'talking';
export type ConversationRole = 'inviter' | 'invitee';

export const conversationStateValidator = v.union(
  v.literal('invited'),
  v.literal('accepted'),
  v.literal('talking'),
);

// Why a conversation ended. `by` (endedBy) is the player who caused it, if anyone did:
//   declined   the invitee said no (by the invitee)
//   withdrawn  the inviter left before the invitee answered (by the inviter)
//   timedOut   nobody answered in time, or they did not reach each other in time (by nobody)
//   left       a player left after accepting (by that player); when they were talking, the other
//              player could still reply for a short time first (see afterLeave)
//   removed    a player left the town (by that player)
export const endReasonValidator = v.union(
  v.literal('declined'),
  v.literal('withdrawn'),
  v.literal('timedOut'),
  v.literal('left'),
  v.literal('removed'),
);
export type EndReason = Infer<typeof endReasonValidator>;

// After a player left while talking: how many messages the other sent before it closed, and what
// closed it: they left too, the time ran out, an invite to or from them, or they left the town.
export const afterLeaveValidator = v.object({
  messages: v.number(),
  closed: v.union(
    v.literal('left'),
    v.literal('timedOut'),
    v.literal('invite'),
    v.literal('removed'),
  ),
});
export type AfterLeave = Infer<typeof afterLeaveValidator>;

// Older archive records: how the "last word" went (said / left / timedOut). No longer written.
export const legacyLastWordOutcomeValidator = v.union(
  v.literal('said'),
  v.literal('left'),
  v.literal('timedOut'),
);

export type ConversationEnding = {
  reason: EndReason;
  by?: string;
  afterLeave?: AfterLeave;
};

type MembershipLike = { playerId: string; status: { kind: string } };
export type ConversationLike = {
  id?: string;
  creator?: string;
  participants: MembershipLike[];
  // Set after a player left while talking: `leaver` is no longer a participant, and the other can
  // still reply until `until`.
  leaving?: { leaver: string; since: number; until: number };
};

export type DerivedConversation = {
  state: ConversationState;
  inviter: string;
  invitee: string;
  // Present after one player left while talking: the remaining participant may still reply.
  leaving?: { leaver: string; remaining: string; since: number; until: number };
};

/**
 * Derive the conversation's state from both memberships. Returns null (and logs) for a
 * combination that should not exist.
 */
export function deriveConversationState(c: ConversationLike): DerivedConversation | null {
  const invalid = () => {
    console.warn(
      `Conversation ${c.id ?? '?'} has an invalid membership combination: ${JSON.stringify({
        creator: c.creator,
        participants: c.participants,
        leaving: c.leaving,
      })}`,
    );
    return null;
  };
  if (!c.creator) {
    return invalid();
  }
  if (c.leaving) {
    const [remaining] = c.participants;
    if (
      c.participants.length !== 1 ||
      remaining.status.kind !== 'participating' ||
      remaining.playerId === c.leaving.leaver ||
      (c.creator !== remaining.playerId && c.creator !== c.leaving.leaver)
    ) {
      return invalid();
    }
    const other = c.creator === remaining.playerId ? c.leaving.leaver : remaining.playerId;
    return {
      state: 'talking',
      inviter: c.creator,
      invitee: other,
      leaving: { ...c.leaving, remaining: remaining.playerId },
    };
  }
  if (c.participants.length !== 2) {
    return invalid();
  }
  const inviter = c.participants.find((m) => m.playerId === c.creator);
  const invitee = c.participants.find((m) => m.playerId !== c.creator);
  if (!inviter || !invitee) {
    return invalid();
  }
  const kinds = `${inviter.status.kind}/${invitee.status.kind}`;
  const state: ConversationState | undefined = (
    {
      'walkingOver/invited': 'invited',
      'walkingOver/walkingOver': 'accepted',
      'participating/participating': 'talking',
    } as Record<string, ConversationState>
  )[kinds];
  if (!state) {
    return invalid();
  }
  return { state, inviter: inviter.playerId, invitee: invitee.playerId };
}

/** The viewer's role and partner in a derived conversation. */
export function viewerSide(d: DerivedConversation, viewer: string) {
  const role: ConversationRole = d.inviter === viewer ? 'inviter' : 'invitee';
  const partner = role === 'inviter' ? d.invitee : d.inviter;
  return { role, partner };
}
