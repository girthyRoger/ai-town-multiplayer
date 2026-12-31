// Carrying someone who has collapsed (body.ts): picked up by anyone near enough who is strong enough and has empty arms, and put down
// where the carrier wants. The carrier has `lifting`, whom they carry, and who is carried has `liftedBy`; `settleLifting`, at every
// step, brings the one along with the other, and parts them as soon as it can't go on: whoever is carried stands again, or the
// carrier can't carry any more, sits down or is gone. So nothing else has to see to it.
//
// The commands are declared as command.ts says; the player API refuses first, with the reason.
import { v } from 'convex/values';
import { COLLISION_THRESHOLD } from '../constants';
import { distance } from '../util/geometry';
import type { Actor } from './actor';
import { type TooWeak, isTooWeak, tooWeakFor } from './body';
import { Town, answeredAtOnce, handsOf } from './command';
import type { Game } from './game';
import { handsReach } from './trades';
import type { Player } from './player';
import { helpless } from './rest';
import { putDownWork, standStill } from './work';

type Hands = Extract<ReturnType<typeof handsOf>, { ok: false }>;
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
  if (!handsReach(who, them)) return no('apart');
  if (who.carrying) return no('armsFull');
  if (who.seat) return no('seated');
  return tooWeakFor(who) ?? { ok: true };
}

/** Someone picked someone up, or put them down: who is carried is told. */
export type LiftHappened = { what: 'lifted' | 'laidDown'; by: string; playerId: string; now: number };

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
      them.position = { ...who.position };
      return [...(was ? [{ what: 'putDown' as const, playerId, was }] : []), { what: 'lifted' as const, by: playerId, playerId: other, now: town.now }];
    },
    refusal: ({ playerId, other }, plan, town) => (plan.reason === 'tooWeak' ? plan.why : liftRefusal(plan.reason, town.nameOf(other), town.playerOf(playerId))),
  }),
  layDown: answeredAtOnce({
    args: { playerId: v.string() },
    plan: (town, { playerId }): { ok: true; other: string } | { ok: false; reason: 'nobody' | 'asleep' | 'fainted' | 'collapsed' } => {
      const who = town.playerOf(playerId);
      const out = helpless(who);
      if (out) return { ok: false, reason: out };
      return who?.lifting === undefined ? { ok: false, reason: 'nobody' } : { ok: true, other: who.lifting };
    },
    apply: (town, { playerId }, { other }) => {
      delete town.playerOf(playerId)!.lifting;
      const them = town.playerOf(other);
      if (them) letDown(town, them);
      return [{ what: 'laidDown', by: playerId, playerId: other, now: town.now }];
    },
    refusal: () => 'You are not carrying anyone.',
  }),
};

export const liftedText = (name: string) => `You pick ${name} up. You walk at half your speed, and your hands are full. town put down lays them down.`;
export const laidDownText = (name: string) => `You put ${name} down.`;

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
