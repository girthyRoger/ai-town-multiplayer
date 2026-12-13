// The one place a conversation's state is derived (town-1oq). The engine keeps a membership per
// player (invited / walkingOver / participating); players are told one of four states, the same
// for both sides:
//
//   invited   the inviter asked, the invitee has not answered yet (a pending invite, not yet a
//             conversation); the invitee's move
//   accepted  both agreed and are walking to each other
//   talking   both are next to each other and can speak; includes the last-word window, when one
//             player has left and the other may send one last message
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
//              player got the last word first
//   removed    a player left the town (by that player)
export const endReasonValidator = v.union(
  v.literal('declined'),
  v.literal('withdrawn'),
  v.literal('timedOut'),
  v.literal('left'),
  v.literal('removed'),
);
export type EndReason = Infer<typeof endReasonValidator>;

// How the respondent's last-word window closed: they said one last thing, left without a word,
// or let the time run out.
export const lastWordOutcomeValidator = v.union(
  v.literal('said'),
  v.literal('left'),
  v.literal('timedOut'),
);
export type LastWordOutcome = Infer<typeof lastWordOutcomeValidator>;

export type ConversationEnding = {
  reason: EndReason;
  by?: string;
  lastWordOutcome?: LastWordOutcome;
};

type MembershipLike = { playerId: string; status: { kind: string } };
export type ConversationLike = {
  id?: string;
  creator?: string;
  participants: MembershipLike[];
  // Set while the respondent has the last word: `leaver` has already left and is no longer a
  // participant.
  lastWord?: { leaver: string; since: number; until: number };
};

export type DerivedConversation = {
  state: ConversationState;
  inviter: string;
  invitee: string;
  // Present in the last-word window: the remaining participant may send one message.
  lastWord?: { leaver: string; respondent: string; since: number; until: number };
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
        lastWord: c.lastWord,
      })}`,
    );
    return null;
  };
  if (!c.creator) {
    return invalid();
  }
  if (c.lastWord) {
    const [respondent] = c.participants;
    if (
      c.participants.length !== 1 ||
      respondent.status.kind !== 'participating' ||
      respondent.playerId === c.lastWord.leaver ||
      (c.creator !== respondent.playerId && c.creator !== c.lastWord.leaver)
    ) {
      return invalid();
    }
    const other = c.creator === respondent.playerId ? c.lastWord.leaver : respondent.playerId;
    return {
      state: 'talking',
      inviter: c.creator,
      invitee: other,
      lastWord: { ...c.lastWord, respondent: respondent.playerId },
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
