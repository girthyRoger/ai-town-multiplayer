// Trades (town-3fb.5): one player offers another next to them so much for so much, and the other agrees
// or not. Both sides change hands at once. It takes no time, in a conversation or outside one, and is
// the only way coins pass from one character to another.
//
// An offer is two sides, each a list of what, how many and when. `now` is the only `when` there is, and
// a side has one item at most, or none (nothing); promises for later (town-g8u) can follow in the same
// form. A player has one offer out at a time. What they carry and hold is checked as they agree, not
// kept apart for them, so an offer can come to nothing then.
//
// The rules here work on plain data, as in buyers.ts, so the engine and the player API (which answers
// before the engine has applied the command) decide in the same way.

import { Infer, v } from 'convex/values';
import type { Actor } from './actor';
import { coinsText } from './chapter';
import { command } from './command';
import { conversationId, parseGameId } from './ids';
import type { Game } from './game';
import { outCold } from './rest';
import { Carrying, STACK_KINDS, freshness, isStackKind, stackKindOf, stackLimit, together, told, tradeable } from './stacks';

export const COINS = 'coins';
/** What can be on a side of an offer: coins, and each kind of stack that its row in STACK_KINDS says is `tradeable`. */
export const traded = () => [COINS, ...Object.keys(STACK_KINDS).filter(tradeable)];
/** How long an offer stands, in game time. */
export const OFFER_MS = 60_000;

export const itemValidator = v.object({
  what: v.string(),
  count: v.number(),
  when: v.literal('now'),
  // Of what spoils and its giver carries as they offer it: as the other is told.
  freshness: v.optional(v.union(v.literal('fresh'), v.literal('stale'))),
});
export type Item = Infer<typeof itemValidator>;
export const sideValidator = v.array(itemValidator);
export type Side = Item[];

// `give` and `want` are said from the side of `from`, who made it. `left`: game time until it lapses.
// `at`: when it was made (wall time); `conversationId`: the conversation the two were in then.
export const offerFields = {
  id: v.string(),
  from: v.string(),
  to: v.string(),
  give: sideValidator,
  want: sideValidator,
  at: v.number(),
  conversationId: v.optional(conversationId),
};
export const offerValidator = v.object({ ...offerFields, left: v.number() });
export type Offer = Infer<typeof offerValidator>;
export type Terms = Pick<Offer, 'give' | 'want'>;

// What a trade came to nothing on: who (`from` or `to`) lacks an item, or has bread that is stale now,
// or arms that can't take what they would get.
const failureValidator = v.object({
  who: v.union(v.literal('from'), v.literal('to')),
  why: v.union(v.literal('lacks'), v.literal('stale'), v.literal('arms')),
  item: itemValidator,
  // With `arms`: what they would still carry.
  holding: v.optional(v.object({ kind: v.string(), count: v.number() })),
});
export type Failure = Infer<typeof failureValidator>;

// How an offer ended. `replaced`: by another offer of its maker's; `countered`: by one back from the other.
// `by`: who fell asleep, fainted or left.
export const endValidator = v.object({
  how: v.union(
    v.literal('accepted'),
    v.literal('failed'),
    v.literal('declined'),
    v.literal('cancelled'),
    v.literal('replaced'),
    v.literal('countered'),
    v.literal('lapsed'),
    v.literal('apart'),
    v.literal('asleep'),
    v.literal('fainted'),
    v.literal('left'),
  ),
  by: v.optional(v.string()),
  failure: v.optional(failureValidator),
});
export type End = Infer<typeof endValidator>;
// An end as one of the two may know it. `theirs`, in place of `failure`: the other could not give, or
// could not take, what was agreed.
export type ToldEnd = End & { theirs?: 'give' | 'take' };

/**
 * An end as `viewer`, one of the two, may know it: why it failed only if it was their own side. Of the
 * other's, no more than that they could not give or take: not whether coins or goods were short, nor
 * what their arms hold, since others learn a character's coins only at the board.
 */
export function endAsTold(offer: Pick<Offer, 'from' | 'to'>, end: ToldEnd, viewer: string): ToldEnd {
  const { failure, ...rest } = end;
  if (!failure || offer[failure.who] === viewer) return end;
  return { ...rest, theirs: failure.why === 'arms' ? 'take' : 'give' };
}

// Every offer that has ended, kept for the page (table `trades`).
export const endedOfferFields = { ...offerFields, end: endValidator };
export const endedOfferValidator = v.object(endedOfferFields);
export type EndedOffer = Infer<typeof endedOfferValidator>;

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

/** "3 fresh bread", "10 coins", "nothing" */
export const sideText = (side: Side) =>
  side.map(({ what, count, freshness: looks }) => (what === COINS ? coinsText(count) : `${count} ${looks ? `${looks} ` : ''}${what}`)).join(' and ') || 'nothing';
export const termsText = ({ give, want }: Terms) => `${sideText(give)} for ${sideText(want)}`;

type NameOf = (playerId: string) => string;

/** Why exactly a trade came to nothing: to `viewer`, whose side failed, or for the page. The other is told by `endAsTold`. */
export function failureText(offer: Pick<Offer, 'from' | 'to'>, { who, why, item, holding }: Failure, nameOf: NameOf, viewer?: string): string {
  const id = offer[who];
  const you = id === viewer;
  const name = nameOf(id);
  const what = item.what === COINS ? coinsText(item.count) : `${item.count} ${item.what}`;
  switch (why) {
    case 'lacks': {
      // Who made the offer had it then; the other may never have.
      const had = who === 'from';
      if (item.what === COINS) return had ? `${you ? 'You no longer have' : `${name} no longer has`} ${what}.` : `${you ? "You don't have" : `${name} doesn't have`} ${what}.`;
      return had ? `${you ? 'You no longer carry' : `${name} no longer carries`} ${what}.` : `${you ? "You don't carry" : `${name} doesn't carry`} ${what}.`;
    }
    case 'stale':
      return `${you ? 'Your' : `${name}'s`} ${item.what} is no longer fresh.`;
    case 'arms': {
      const arms = you ? 'Your arms' : `${name}'s arms`;
      if (holding!.count >= stackLimit(holding!.kind)) return `${arms} are full of ${holding!.kind}.`;
      return holding!.kind === item.what ? `${arms} have no room for ${item.count} more ${item.what}.` : `${arms} hold ${told(holding!)}.`;
    }
  }
}

/** "Rosa offers you 3 bread for 10 coins." `inPlaceOf`: what it replaces, of the maker's or, countered, mine. */
export function offerText(from: string, terms: Terms, inPlaceOf?: { mine: boolean } & Terms): string {
  const was = inPlaceOf ? `, in place of ${inPlaceOf.mine ? 'your offer of ' : ''}${termsText(inPlaceOf)}` : '';
  return `${from} offers you ${termsText(terms)}${was}.`;
}

/** What changed hands, to one of the two: what they gave and got, and the coins they hold now. */
export const tradedText = (other: string, gave: Side, got: Side, coins: number) =>
  `You gave ${other} ${sideText(gave)} and got ${sideText(got)}. You hold ${coinsText(coins)}.`;

/** That an offer is over, without a trade, to one of the two: no more than they may know (`endAsTold`). */
export function overText(offer: Pick<Offer, 'from' | 'to'> & Terms, ended: ToldEnd, nameOf: NameOf, viewer: string): string {
  const end = endAsTold(offer, ended, viewer);
  const mine = offer.from === viewer;
  const other = nameOf(mine ? offer.to : offer.from);
  const terms = termsText(offer);
  const it = mine ? `Your offer to ${other} of ${terms}` : `${other}'s offer of ${terms}`;
  const who = end.by === viewer ? 'you' : other;
  switch (end.how) {
    case 'declined':
      return mine ? `${other} declined your offer of ${terms}.` : `You declined ${it}.`;
    case 'cancelled':
    case 'replaced':
      return mine ? `You no longer offer ${other} ${terms}.` : `${other} no longer offers you ${terms}.`;
    case 'countered':
      return `${it} is over: ${mine ? other : 'you'} made an offer back.`;
    case 'lapsed':
      return `${it} has lapsed.`;
    case 'apart':
      return `${it} is over: you are no longer within reach of each other.`;
    case 'asleep':
      return `${it} is over: ${who} fell asleep.`;
    case 'fainted':
      return `${it} is over: ${who} fainted.`;
    case 'left':
      return `${it} is over: ${who} left the town.`;
    case 'failed':
      return `${it} came to nothing: ${end.theirs ? `${other} cannot ${end.theirs} what was agreed.` : failureText(offer, end.failure!, nameOf, viewer).replace(/^You/, 'you')}`;
    case 'accepted':
      return `${it} was accepted.`;
  }
}

/** An offer and how it ended, for the page: "Rosa offered Bo 3 bread for 10 coins. Bo accepted." */
export function offerStory(offer: Pick<Offer, 'from' | 'to'> & Terms, end: End | undefined, nameOf: NameOf): string {
  const [from, to] = [nameOf(offer.from), nameOf(offer.to)];
  const by = end?.by ? nameOf(end.by) : '';
  const endings: Record<End['how'], string> = {
    accepted: `${to} accepted.`,
    declined: `${to} declined.`,
    cancelled: `${from} took it back.`,
    replaced: `${from} made another offer instead.`,
    countered: `${to} made an offer back.`,
    lapsed: 'It lapsed.',
    apart: 'They moved apart.',
    asleep: `${by} fell asleep.`,
    fainted: `${by} fainted.`,
    left: `${by} left the town.`,
    failed: end?.failure ? `It came to nothing: ${failureText(offer, end.failure, nameOf)}` : '',
  };
  return `${from} offered ${to} ${termsText(offer)}.${end ? ` ${endings[end.how]}` : ''}`;
}

// ---------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------

/** Within reach of each other: on the same cell or one of the 8 around it, in the same area. */
export function handsReach(a: Actor, b: Actor): boolean {
  const off = (p: number, q: number) => Math.abs(Math.round(p) - Math.round(q));
  return a.inside === b.inside && Math.max(off(a.position.x, b.position.x), off(a.position.y, b.position.y)) <= 1;
}

/** A side as a player gives it, checked, or what is wrong with it. */
export function readSide(given: Array<{ what: string; count: number }>): Side | { problem: string } {
  if (given.length > 1) return { problem: 'Each side of an offer is one kind of thing, or nothing.' };
  const side: Side = [];
  for (const { what, count } of given) {
    const kind = /^coins?$/i.test(what.trim()) ? COINS : stackKindOf(what);
    if (!kind || !traded().includes(kind)) return { problem: `"${what.trim()}" can't be traded. What can be: ${traded().join(', ')}.` };
    if (!Number.isInteger(count) || count < 1) return { problem: `Say how many ${kind}, as a whole number of at least 1.` };
    side.push({ what: kind, count, when: 'now' });
  }
  return side;
}

/** A side as its giver offers it: with how fresh what they carry is. */
export const asOffered = (side: Side, giver: Actor): Side =>
  side.map((item) => {
    const looks = giver.carrying?.kind === item.what ? freshness(giver.carrying) : undefined;
    return { ...item, ...(looks ? { freshness: looks } : {}) };
  });

const countIn = (side: Side, what: string) => side.filter((i) => i.what === what).reduce((sum, i) => sum + i.count, 0);

/** The first item of a side its giver doesn't have, or that is no longer as fresh as it was offered. */
export function lacking(side: Side, who: Actor): { reason: 'lacks' | 'stale'; item: Item } | undefined {
  for (const item of side) {
    const has = item.what === COINS ? who.coins ?? 0 : who.carrying?.kind === item.what ? who.carrying.count : 0;
    if (has < countIn(side, item.what)) return { reason: 'lacks', item };
    if (item.freshness === 'fresh' && freshness(who.carrying!) !== 'fresh') return { reason: 'stale', item };
  }
  return undefined;
}

/** What someone carries once they have given a side, and what they give of it. */
function handOver(side: Side, who: Actor): { kept?: Carrying; given: Carrying[] } {
  const { carrying } = who;
  const gone = carrying ? countIn(side, carrying.kind) : 0;
  if (!carrying || !gone) return { kept: carrying, given: [] };
  return {
    kept: carrying.count > gone ? { ...carrying, count: carrying.count - gone } : undefined,
    given: [{ ...carrying, count: gone }],
  };
}

type Party = 'from' | 'to';
/** Why two can't trade now, whatever the offer: one has left the town or is out cold, or they are not within reach. */
type Parted = { ok: false; reason: 'left' | 'asleep' | 'fainted'; who: Party } | { ok: false; reason: 'apart' };
/** Why a side can't be met: `who` lacks an item, has bread that is stale now, or arms that can't take what they would get. */
type Unmet = { ok: false; reason: 'lacks' | 'stale'; who: Party; item: Item } | { ok: false; reason: 'arms'; who: Party; item: Item; holding: { kind: string; count: number } };
export type TradePlan = { ok: true; offer: Offer } | Parted | Unmet;

/** Why the two can't trade now, whatever is offered; undefined: they can. Either is absent when not in the town. */
function parted(from: Actor | undefined, to: Actor | undefined): Parted | undefined {
  if (!from || !to) return { ok: false, reason: 'left', who: from ? 'to' : 'from' };
  for (const [who, p] of [['from', from], ['to', to]] as const) {
    const out = outCold(p);
    if (out) return { ok: false, reason: out, who };
  }
  return handsReach(from, to) ? undefined : { ok: false, reason: 'apart' };
}

/** Whether the two can trade as they are now: each has what they give, and arms for what they get. */
export function planTrade(offer: Offer, from: Actor | undefined, to: Actor | undefined): TradePlan {
  const gone = parted(from, to);
  if (gone) return gone;
  const sides = { from: from!, to: to! };
  const short = lacking(offer.give, sides.from);
  if (short) return { ok: false, who: 'from', ...short };
  const owing = lacking(offer.want, sides.to);
  if (owing) return { ok: false, who: 'to', ...owing };
  for (const [who, gives, gets] of [
    ['to', offer.want, offer.give],
    ['from', offer.give, offer.want],
  ] as const) {
    const { kept } = handOver(gives, sides[who]);
    const item = gets.find((i) => isStackKind(i.what));
    if (!item) continue;
    if ((kept && kept.kind !== item.what) || (kept?.count ?? 0) + item.count > stackLimit(item.what)) {
      return { ok: false, reason: 'arms', who, item, holding: { kind: kept?.kind ?? item.what, count: kept?.count ?? 0 } };
    }
  }
  return { ok: true, offer };
}

/** How an offer ends that is agreed to, or can't stand, by what was planned. */
export function endOf(offer: Pick<Offer, 'from' | 'to'>, plan: TradePlan): End {
  if (plan.ok) return { how: 'accepted' };
  switch (plan.reason) {
    case 'left':
    case 'asleep':
    case 'fainted':
      return { how: plan.reason, by: offer[plan.who] };
    case 'apart':
      return { how: 'apart' };
    case 'lacks':
    case 'stale':
    case 'arms': {
      const { ok: _, reason: why, ...failure } = plan;
      return { how: 'failed', failure: { why, ...failure } };
    }
  }
}

/** Both sides move at once; bread put with bread takes the older age. */
export function applyTrade(from: Actor, to: Actor, { offer }: TradePlan & { ok: true }) {
  const [out, back] = [handOver(offer.give, from), handOver(offer.want, to)];
  const take = (who: Actor, kept: Carrying | undefined, got: Carrying[]) => {
    let carrying = kept;
    for (const item of got) carrying = together(item.kind, (carrying?.count ?? 0) + item.count, carrying?.age, item.age);
    if (carrying) who.carrying = carrying;
    else delete who.carrying;
  };
  take(from, out.kept, back.given);
  take(to, back.kept, out.given);
  const paid = countIn(offer.give, COINS) - countIn(offer.want, COINS);
  from.coins = (from.coins ?? 0) - paid;
  to.coins = (to.coins ?? 0) + paid;
}

/** The offers a new one takes the place of: the maker's own, and one from the other to them. */
export const replacedBy = (offers: Offer[], { from, to }: Pick<Offer, 'from' | 'to'>) =>
  offers.filter((o) => o.from === from || (o.from === to && o.to === from));

/** An offer as a player is shown it in `look`: from the side of who made it. */
export const offerView = ({ id, give, want, left }: Offer) => ({ id, give, want, secondsLeft: Math.max(0, Math.ceil(left / 1000)) });

// ---------------------------------------------------------------------------
// The engine
// ---------------------------------------------------------------------------

const playerOf = (game: Game, id: string) => game.world.players.get(parseGameId('players', id));

/** What follows once an offer is over: it is logged, kept for the page, and told to those of the two in `tell`. */
function offerEnded(game: Game, offer: Offer, end: End, tell: string[] = [offer.from, offer.to]) {
  const { left: _, ...made } = offer;
  game.endedOffers.push({ ...made, end });
  const { id, from, to, give, want, conversationId: talk } = offer;
  const characterOf = (playerId: string) => playerOf(game, playerId)?.human ?? '';
  const row = { offer: id, playerId: from, other: to, characters: [characterOf(from), characterOf(to)], ...(talk ? { conversationId: talk } : {}) };
  // The town's own log, told to nobody: with why exactly it failed.
  if (end.how === 'accepted') game.log({ kind: 'traded', ...row, gave: give, got: want });
  else game.log({ kind: 'offerEnded', ...row, give, want, end });
  for (const playerId of tell) {
    const other = playerId === from ? to : from;
    if (end.how === 'accepted') {
      const [gave, got] = playerId === from ? [give, want] : [want, give];
      game.recordEvent({ kind: 'tradeDone', playerId, other, gave, got, coins: playerOf(game, playerId)?.coins ?? 0 }, [playerId]);
    } else {
      game.recordEvent({ kind: 'tradeOver', playerId, other, mine: playerId === from, give, want, end: endAsTold(offer, end, playerId) }, [playerId]);
    }
  }
}

/** Why an offer between two can't stand now, whatever is on it. */
function endingNow(game: Game, offer: Offer): End | undefined {
  const gone = parted(playerOf(game, offer.from), playerOf(game, offer.to));
  return gone && endOf(offer, gone);
}

const without = (offers: Offer[], ...gone: Offer[]) => offers.filter((o) => !gone.some((g) => g.id === o.id));

/** An offer ends without a command of either. */
function endOffer(game: Game, offer: Offer, end: End) {
  game.world.offers = without(game.world.offers, offer);
  offerEnded(game, offer, end);
}

/** Offers run out, or end as one of the two walks off, falls asleep or faints. */
export function tickTrades(game: Game, dt: number) {
  for (const offer of [...game.world.offers]) {
    offer.left -= dt;
    const end = endingNow(game, offer) ?? (offer.left <= 0 ? { how: 'lapsed' as const } : undefined);
    if (end) endOffer(game, offer, end);
  }
}

/** Someone is leaving the town: before they are gone from it. */
export function tradesLeft(game: Game, playerId: string) {
  for (const offer of game.world.offers.filter((o) => o.from === playerId || o.to === playerId)) endOffer(game, offer, { how: 'left', by: playerId });
}

// ---------------------------------------------------------------------------
// The commands
// ---------------------------------------------------------------------------

type OfferPlan =
  // `replaces`: the offers it takes the place of, also when it can't stand itself: the two may have moved since
  // its maker was answered. `cant`: why not.
  | { ok: true; offer: Offer; replaces: Offer[]; cant?: Parted | Unmet }
  // Why not: one of the two is no CLI player.
  | { ok: false; reason: 'notCli' };

type AnswerPlan =
  // The offer is over by it, whatever the answer. `trade`: with `accept`, whether they trade.
  | { ok: true; offer: Offer; trade?: TradePlan }
  // Why not: it ended in the meantime, and both were told.
  | { ok: false; reason: 'noOffer' };

export const tradeCommands = {
  offerTrade: command({
    args: { playerId: v.string(), to: v.string(), offer: v.string(), give: sideValidator, want: sideValidator, at: v.number() },
    plan: ({ world, playerOf, talkOf }, { playerId: from, to, offer: id, give, want, at }): OfferPlan => {
      const [me, other] = [playerOf(from), playerOf(to)];
      if (!me?.human || (other && !other.human)) return { ok: false, reason: 'notCli' };
      const talk = talkOf(from, to);
      const offer: Offer = { id, from, to, give, want, at, left: OFFER_MS, ...(talk ? { conversationId: talk } : {}) };
      const short = lacking(give, me);
      const cant = parted(me, other) ?? (short && { ok: false, who: 'from', ...short });
      return { ok: true, offer, replaces: replacedBy(world.offers, offer), ...(cant ? { cant } : {}) };
    },
    apply: ({ world }, _, { offer, replaces, cant }) => {
      world.offers = [...without(world.offers, ...replaces), ...(cant ? [] : [offer])];
    },
    applied: (game, _, { offer, replaces, cant }) => {
      const { from, to, give, want } = offer;
      let inPlaceOf: ({ mine: boolean } & Terms) | undefined;
      for (const old of replaces) {
        const countered = old.from === to;
        // Told in the new offer itself, if it is to the same player and stands.
        const told = !cant && (countered || old.to === to);
        if (told) inPlaceOf = countered || !inPlaceOf ? { mine: countered, give: old.give, want: old.want } : inPlaceOf;
        offerEnded(game, old, { how: countered ? 'countered' : 'replaced' }, told ? [] : [countered ? to : old.to]);
      }
      // The other never hears of one that can't stand.
      if (cant) return offerEnded(game, offer, endOf(offer, cant), [from]);
      game.recordEvent({ kind: 'tradeOffer', playerId: to, other: from, offer: offer.id, give, want, ...(inPlaceOf ? { inPlaceOf } : {}) }, [to]);
    },
    error: () => 'Only CLI players trade',
  }),
  answerTrade: command({
    args: {
      playerId: v.string(),
      offer: v.string(),
      what: v.union(v.literal('accept'), v.literal('decline'), v.literal('cancel')),
      // With `accept`: whether the player was told that it is done.
      done: v.optional(v.boolean()),
    },
    plan: ({ world, playerOf }, { playerId, offer: id, what }): AnswerPlan => {
      const offer = world.offers.find((o) => o.id === id && (what === 'cancel' ? o.from : o.to) === playerId);
      if (!offer) return { ok: false, reason: 'noOffer' };
      return { ok: true, offer, ...(what === 'accept' ? { trade: planTrade(offer, playerOf(offer.from), playerOf(offer.to)) } : {}) };
    },
    apply: ({ world, playerOf }, _, { offer, trade }) => {
      if (trade?.ok) applyTrade(playerOf(offer.from)!, playerOf(offer.to)!, trade);
      world.offers = without(world.offers, offer);
    },
    applied: (game, { playerId, what, done }, { offer, trade }) => {
      const other = playerId === offer.from ? offer.to : offer.from;
      if (!trade) return offerEnded(game, offer, { how: what === 'cancel' ? 'cancelled' : 'declined' }, [other]);
      // Who accepted has been answered already, unless it went otherwise than they were told.
      offerEnded(game, offer, endOf(offer, trade), trade.ok === !!done ? [other] : [other, playerId]);
    },
    error: ({ offer, what }) => `No offer ${offer} to ${what}`,
  }),
};
