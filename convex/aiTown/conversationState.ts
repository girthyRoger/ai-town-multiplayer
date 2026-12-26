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
//   timedOut   nobody answered in time, they did not reach each other in time, or (talking)
//              nobody spoke for two minutes (town-a6y) (by nobody)
//   left       a player left after accepting (by that player); when they were talking, the other
//              player could still reply for a short time first (see afterLeave); or, before that, went
//              through a door, away from the other, an invite not yet answered included
//   removed    a player left the town (by that player)
//   inConversation  a pending invite closed because one of its two players went into another
//              conversation (by that player) (town-vfd)
//   fainted    a player fainted from hunger (by that player) (town-3xm.1); not since town-eno.2,
//              kept for older records and CLIs
export const endReasonValidator = v.union(
  v.literal('declined'),
  v.literal('withdrawn'),
  v.literal('timedOut'),
  v.literal('left'),
  v.literal('removed'),
  v.literal('inConversation'),
  v.literal('fainted'),
  // A player fell asleep (by that player) (town-4rn.3).
  v.literal('asleep'),
  // A player died (by that player) (town-0jt.1).
  v.literal('died'),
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
  created?: number;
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
      remaining.playerId === c.leaving.leaver
    ) {
      return invalid();
    }
    // The last two of a group that grew may both have come in later (its creator left earlier):
    // then the one who left stands as the inviter.
    const inviter = c.creator === remaining.playerId ? remaining.playerId : c.leaving.leaver;
    const other = inviter === remaining.playerId ? c.leaving.leaver : remaining.playerId;
    return {
      state: 'talking',
      inviter,
      invitee: other,
      leaving: { ...c.leaving, remaining: remaining.playerId },
    };
  }
  // A group (town-a4x.8): more than two, or two of whom neither started it (it grew, and its
  // creator left). Talking when everyone in it is; the pair rules below are unchanged.
  const creatorIn = c.participants.some((m) => m.playerId === c.creator);
  if (c.participants.length > 2 || (c.participants.length === 2 && !creatorIn)) {
    if (!c.participants.every((m) => m.status.kind === 'participating')) {
      return invalid();
    }
    const first = c.participants.find((m) => m.playerId === c.creator) ?? c.participants[0];
    const second = c.participants.find((m) => m !== first)!;
    return { state: 'talking', inviter: first.playerId, invitee: second.playerId };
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

// A live conversation as the engine holds it (memberships in a Map) or as stored in the world
// document (an array).
export type LiveConversationLike = Omit<ConversationLike, 'participants'> & {
  participants: MembershipLike[] | Map<string, MembershipLike>;
};
function members(c: LiveConversationLike): MembershipLike[] {
  return Array.isArray(c.participants) ? c.participants : [...c.participants.values()];
}

/**
 * A player's live conversations, sorted out (town-vfd). Pending invites are kept apart from
 * conversations: a player can have any number of invites waiting for their answer and one invite
 * of their own waiting for an answer, but is in at most one conversation (accepted or talking),
 * and then has no pending invites. Going into a conversation closes every other pending invite
 * to or from both players (reason `inConversation`).
 *
 *   active    the accepted or talking conversation (also while the partner has just left and the
 *             player can still reply; an invalid combination counts here too, so it can be left)
 *   outgoing  my invite, waiting for an answer
 *   incoming  invites to me, waiting for my answer, oldest first
 *   busy      in a conversation that blocks invites: active, and not just finishing after the
 *             partner left (an invite to or from them closes that)
 */
export function sortConversations<C extends LiveConversationLike>(
  conversations: Iterable<C>,
  playerId: string,
) {
  let active: C | undefined;
  let outgoing: C | undefined;
  const incoming: C[] = [];
  for (const c of conversations) {
    const participants = members(c);
    if (!participants.some((m) => m.playerId === playerId)) {
      continue;
    }
    const d = deriveConversationState({
      id: c.id,
      creator: c.creator,
      participants,
      leaving: c.leaving,
    });
    if (d?.state === 'invited') {
      if (d.inviter === playerId) {
        outgoing = c;
      } else {
        incoming.push(c);
      }
    } else {
      active = c;
    }
  }
  incoming.sort((a, b) => (a.created ?? 0) - (b.created ?? 0));
  return { active, outgoing, incoming, busy: !!active && !active.leaving };
}

/** The other player in a live conversation (or the one who left it, for the one remaining). */
export function partnerIn(c: LiveConversationLike, playerId: string): string | undefined {
  return (
    members(c).find((m) => m.playerId !== playerId)?.playerId ??
    (c.leaving && c.leaving.leaver !== playerId ? c.leaving.leaver : undefined)
  );
}

/**
 * Whether `player` may invite `invitee` (town-vfd), and what happens. The engine and the player
 * API both use it, so they agree. In order:
 *   busy          the player is in a conversation
 *   crossed       the invitee has already invited the player: accept that invite instead
 *   inviteeBusy   the invitee is in a conversation (only a conversation blocks)
 *   alreadyInvited  the player's own invite to the invitee is waiting
 *   waiting       the player's invite to someone else is waiting (`force` withdraws it)
 *   invitedYou    an invite to the player is waiting (`force` sends it anyway)
 *   ok            send it (withdrawing the player's own invite to someone else if `force`)
 */
export type InviteCheck<C> =
  | { kind: 'busy'; conversation: C }
  | { kind: 'crossed'; conversation: C }
  | { kind: 'inviteeBusy'; conversation: C }
  | { kind: 'alreadyInvited'; conversation: C }
  | { kind: 'waiting'; conversation: C }
  | { kind: 'invitedYou'; invites: C[] }
  | { kind: 'ok'; replaces?: C; invitesWaiting: C[] };

export function checkInvite<C extends LiveConversationLike>(
  conversations: C[],
  player: string,
  invitee: string,
  force = false,
): InviteCheck<C> {
  const mine = sortConversations(conversations, player);
  const theirs = sortConversations(conversations, invitee);
  if (mine.busy) {
    return { kind: 'busy', conversation: mine.active! };
  }
  const crossed = mine.incoming.find((c) => c.creator === invitee);
  if (crossed) {
    return { kind: 'crossed', conversation: crossed };
  }
  if (theirs.busy) {
    return { kind: 'inviteeBusy', conversation: theirs.active! };
  }
  if (mine.outgoing && partnerIn(mine.outgoing, player) === invitee) {
    return { kind: 'alreadyInvited', conversation: mine.outgoing };
  }
  if (mine.outgoing && !force) {
    return { kind: 'waiting', conversation: mine.outgoing };
  }
  if (mine.incoming.length > 0 && !force) {
    return { kind: 'invitedYou', invites: mine.incoming };
  }
  return { kind: 'ok', replaces: mine.outgoing, invitesWaiting: mine.incoming };
}
