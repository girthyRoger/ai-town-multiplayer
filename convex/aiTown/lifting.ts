// Carrying someone who has collapsed (body.ts): picked up by anyone near enough who is strong enough and has empty arms, and put down
// where the carrier wants. The carrier has `lifting`, whom they carry, and who is carried has `liftedBy`; `settleLifting`, at every
// step, brings the one along with the other, and parts them as soon as it can't go on: whoever is carried stands again, or the
// carrier can't carry any more, sits down or is gone. So nothing else has to see to it.
//
// They can be laid in a bed too: the carrier's own, their own, or one that is the town's or nobody's, as those in the public house; never one with a price on
// it. They lie in it (`collapsed.bed`, rest.ts) until they come round or are picked up again, and nobody else can have it.
//
// The commands are declared as command.ts says; the player API refuses first, with the reason.
import { v } from 'convex/values';
import { COLLISION_THRESHOLD } from '../constants';
import { distance } from '../util/geometry';
import type { Actor } from './actor';
import { type TooWeak, isTooWeak, tooWeakFor } from './body';
import { Town, answeredAtOnce, handsOf } from './command';
import type { Game } from './game';
import { aThing } from './names';
import { STRAW_BED } from './builds';
import { isBed } from './furniture';
import { lettingTo, maySleepIn } from './rents';
import { canBeSleptIn } from './shelter';
import { BEDS, ThingDef, thingWithinReach } from './things';
import { handsReach } from './trades';
import type { Player } from './player';
import { Helpless, SleepSpotId, bedOf, helpless, spotIn } from './rest';
import { putDownWork, standStill } from './work';

type Hands = Extract<ReturnType<typeof handsOf>, { ok: false }>;
type BedOut = 'noBed' | 'bedTaken' | 'bedLet' | 'bedNotYours';
/**
 * The bed within a carrier's reach that they may lay someone in: the nearest of the kind that heals them best (`BEDS`). `at`: only that one. With none,
 * why, by the nearest there is.
 */
export function bedToLayIn({ things, world, players }: Pick<Town, 'things' | 'world' | 'players'>, who: Actor, them: Actor, at?: string): ThingDef | { why: BedOut } {
  const lain = new Set([...players()].flatMap((p) => bedOf(p) ?? []));
  const whyNot = (bed: ThingDef): BedOut | undefined => {
    if (!canBeSleptIn(world.placed, bed)) return 'noBed';
    if (lain.has(bed.id)) return 'bedTaken';
    if (bed.kind === STRAW_BED) return [who, them].some((p) => maySleepIn(world, bed, p)) ? undefined : 'bedNotYours';
    const lettings = [who, them].map((p) => lettingTo(world, p.human)(bed));
    if (lettings.some((l) => !l)) return undefined;
    if (lettings[0]!.price !== undefined) return 'bedLet';
    if (lettings[0]!.taken || lettings[1]!.taken) return 'bedTaken';
    return lettings.some((l) => l!.mine) ? undefined : 'bedNotYours';
  };
  const beds = at === undefined ? things : things.filter((t) => t.id === at);
  for (const kind of BEDS) {
    const bed = thingWithinReach(beds, kind, who, (t) => !!whyNot(t));
    if (bed) return bed;
  }
  const near = BEDS.flatMap((kind) => thingWithinReach(beds, kind, who) ?? [])[0];
  return { why: near ? whyNot(near)! : 'noBed' };
}

/** Whether someone is beside another: of one laid in a bed, who lies at its head, also at the cell where they were laid from. */
export const canReach = (who: Actor, them: Actor) => handsReach(who, them) || (!!them.collapsed?.bed && handsReach(who, { ...them, position: them.collapsed.bed.from }));

type LiftPlan = { ok: true } | Hands | TooWeak | { ok: false; reason: 'gone' | 'standing' | 'carried' | 'apart' | 'armsFull' | 'seated' };

function planLift(town: Town, playerId: string, other: string): LiftPlan {
  const hands = handsOf(town, playerId);
  if (!hands.ok) return hands;
  const { who } = hands;
  const them = town.playerOf(other);
  const no = (reason: (LiftPlan & { ok: false })['reason']) => ({ ok: false, reason }) as LiftPlan;
  if (!them || other === playerId) return no('gone');
  if (!them.collapsed) return no('standing');
  if (them.liftedBy !== undefined) return no('carried');
  if (!canReach(who, them)) return no('apart');
  if (who.carrying) return no('armsFull');
  if (who.seat) return no('seated');
  return tooWeakFor(who) ?? { ok: true };
}

/** Someone picked someone up, or put them down: who is carried is told. `bed`: the bed that they lie in now. */
export type LiftHappened = { by: string; playerId: string; now: number } & ({ what: 'lifted' } | { what: 'laidDown'; bed?: { id: string; kind: string } });

/** As `bed`: whichever suits. */
export const ANY_BED = 'any';

export const liftingCommands = {
  lift: answeredAtOnce({
    args: { playerId: v.string(), other: v.string() },
    plan: (town, { playerId, other }): LiftPlan => planLift(town, playerId, other),
    apply: (town, { playerId, other }) => {
      const [who, them] = [town.playerOf(playerId)!, town.playerOf(other)!];
      standStill(who);
      const was = putDownWork(who, { stacks: town.world.stacks, canLie: town.canLie });
      who.lifting = other;
      them.liftedBy = playerId;
      if (them.collapsed) them.collapsed = { since: them.collapsed.since };
      them.position = { ...who.position };
      return [...(was ? [{ what: 'putDown' as const, playerId, was }] : []), { what: 'lifted' as const, by: playerId, playerId: other, now: town.now }];
    },
    refusal: ({ playerId, other }, plan, town) => (plan.reason === 'tooWeak' ? plan.why : liftRefusal(plan.reason, town.nameOf(other), town.playerOf(playerId))),
  }),
  layDown: answeredAtOnce({
    // `bed`: in the bed by this id, or, `any`, in the one that suits; absent: on the ground.
    args: { playerId: v.string(), bed: v.optional(v.string()) },
    plan: (town, { playerId, bed }): { ok: true; other: string; bed?: ThingDef } | { ok: false; reason: 'nobody' | BedOut | Helpless } => {
      const who = town.playerOf(playerId);
      const out = helpless(who);
      if (out) return { ok: false, reason: out };
      const them = who?.lifting === undefined ? undefined : town.playerOf(who.lifting);
      if (!them) return { ok: false, reason: 'nobody' };
      const other = who!.lifting!;
      if (bed === undefined) return { ok: true, other };
      const found = bedToLayIn(town, who!, them, bed === ANY_BED ? undefined : bed);
      return 'why' in found ? { ok: false, reason: found.why } : { ok: true, other, bed: found };
    },
    apply: (town, { playerId }, { other, bed }): LiftHappened[] => {
      const who = town.playerOf(playerId)!;
      delete who.lifting;
      const them = town.playerOf(other)!;
      if (bed) {
        delete them.liftedBy;
        them.collapsed = { since: them.collapsed?.since ?? town.now, bed: { thingId: bed.id, on: spotIn(bed) as Exclude<SleepSpotId, 'ground'>, from: { ...who.position } } };
        them.position = { x: bed.cells[0][0], y: bed.cells[0][1] };
      } else letDown(town, them);
      return [{ what: 'laidDown', by: playerId, playerId: other, now: town.now, ...(bed ? { bed: { id: bed.id, kind: bed.kind } } : {}) }];
    },
    refusal: (_, plan) => layDownRefusal(plan),
  }),
};

export const liftedText = (name: string) => `You pick ${name} up. You walk at half your speed, and your hands are full. town put down lays them down, and town put down bed lays them in the bed next to you.`;
export const laidDownText = (name: string, bed?: string) => (bed ? `You lay ${name} in ${inBed(bed)}.` : `You put ${name} down.`);
/** "a bed", "a straw bed": as both are told where they lie. */
export const inBed = (kind: string) => aThing(isBed(kind) ? 'bed' : kind);
/** What who is carried is told. `where`: the building that they are in, if they are in one. */
export const layText = (by: string, { bed, where }: { bed?: string; where?: string }) => `${by} ${bed ? `laid you in ${inBed(bed)}` : 'put you down'}${where ? ` in ${where}` : ''}.`;

export function layDownRefusal({ reason }: { reason: string }): string {
  switch (reason as 'nobody' | BedOut) {
    case 'nobody':
      return 'You are not carrying anyone.';
    case 'noBed':
      return 'There is no bed next to you.';
    case 'bedTaken':
      return 'The bed next to you is taken.';
    case 'bedLet':
      return 'The bed next to you is let at a price, and nobody is laid in one of those.';
    case 'bedNotYours':
      return 'The bed next to you is neither yours nor theirs. You can lay them in a bed of yours or theirs, or in one in the public house.';
  }
}

export function liftRefusal(reason: Exclude<(LiftPlan & { ok: false })['reason'], Hands['reason'] | TooWeak['reason']>, name: string, who?: Actor): string {
  switch (reason) {
    case 'gone':
      return `${name} is not here any more.`;
    case 'standing':
      return `${name} has not collapsed, and nobody on their feet can be carried.`;
    case 'carried':
      return `Someone is carrying ${name} already.`;
    case 'apart':
      return `You are not next to ${name}: town move ${name}.`;
    case 'armsFull':
      return `Your arms are full: you carry ${who?.carrying?.kind ?? 'something'}. town drop puts it down.`;
    case 'seated':
      return 'You are sitting down: town stop gets you up.';
  }
}

const BESIDE = [[0, 1], [1, 0], [-1, 0], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
/** They are carried no more, and lie on the nearest free cell: not the one that their carrier stands on, if there is another. */
function letDown({ players, canLie }: Pick<Town, 'players' | 'canLie'>, them: Actor & { id?: string }) {
  delete them.liftedBy;
  const taken = [...players()].filter((p) => p !== them && p.liftedBy === undefined && p.inside === them.inside).map((p) => p.position);
  const [x, y] = [Math.round(them.position.x), Math.round(them.position.y)];
  const isGround = canLie(them);
  const free = [[0, 0], ...BESIDE].map(([dx, dy]) => ({ x: x + dx, y: y + dy })).find((cell) => isGround(cell.x, cell.y) && !taken.some((at) => distance(at, cell) < COLLISION_THRESHOLD));
  them.position = free ?? { x, y };
}

const canLift = (p: Player) => !helpless(p) && !p.seat && !isTooWeak(p);

/** Everyone who is carried is where their carrier is, or is let down. */
export function settleLifting(game: Game) {
  const { players } = game.world;
  for (const p of players.values()) {
    const them = p.lifting && players.get(p.lifting as Player['id']);
    if (p.lifting !== undefined && !(them && them.liftedBy === p.id && them.collapsed && canLift(p))) delete p.lifting;
  }
  for (const them of players.values()) {
    // Their bed is gone from under them.
    const bed = them.collapsed?.bed;
    if (bed && !game.worldMap.things.some((t) => t.id === bed.thingId)) {
      them.collapsed = { since: them.collapsed!.since };
      letDown({ players: () => players.values(), canLie: game.canLie }, them);
    }
    if (them.liftedBy === undefined) continue;
    const carrier = players.get(them.liftedBy as Player['id']);
    if (carrier?.lifting === them.id) {
      them.position = { ...carrier.position };
      if (carrier.inside === undefined) delete them.inside;
      else them.inside = carrier.inside;
      continue;
    }
    letDown({ players: () => players.values(), canLie: game.canLie }, them);
  }
}
