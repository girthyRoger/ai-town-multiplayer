// The commands that put up what players build, declared as command.ts says (epics town-p59, town-b4k, town-beo): the ground
// is held for it, someone works on it, and a site is taken down again. The rules are in ground.ts and building.ts.
//
// None of them puts up what blocks the ground (command.ts, `rejoin`): a site can be walked across, and stands only by
// timed work, in the engine (raising.ts). The player API refuses first, with the reason; the engine's refusal covers what
// changed in between, as when another held the ground first.
import { v } from 'convex/values';
import type { Actor } from './actor';
import { toolSpeed } from './belt';
import { PIECE_MS, bring, buildRow, isConfirmed, isFitted, wantsOf } from './building';
import { GroundRefused, groundRefusal, takeDownRefusal, workRefusal } from './buildText';
import { LEAN_TO, STRAW_BED, footprint, isBuild } from './builds';
import { Town, aimedAtOnce, answeredAtOnce, doer, handsOf } from './command';
import { misfits } from './ground';
import { freePlace, ownerOf } from './homes';
import { Placed, addPlaced, fittingsOf, placedId } from './placed';
import { withinReach } from './reach';
import { WorkRefusedAt, planTakeDown, planWork } from './sites';
import { bareLeanToAt, isShelter, openStrawAt } from './shelter';
import { isInUse, mustEmpty, takeDown } from './takeDown';
import { canSeePlayer, nearestCell } from './vision';
import { beginWork } from './work';
import { TIERS } from './tools';
import { InSpirits, inSpirits, workTime } from './workSpeed';

type Spot = { kind: string; x: number; y: number };
type Refused<Why> = { ok: false } & Why;

/**
 * Whether the ground can be held for something, its top left cell there: a building's by whoever sees the spot, and what is
 * built with bare hands where they are; and that of a bed or a chest by the owner of the house they are in, at its next free place.
 */
export function planGround({ map, world }: Pick<Town, 'map'> & { world: Pick<Town['world'], 'soil' | 'placed'> }, who: Actor, { kind, x, y }: Spot): { ok: true } | Refused<GroundRefused> {
  if (isFitted(kind)) {
    const place = freePlace(world.placed, who, kind);
    return !place.ok || (place.x === x && place.y === y) ? place : { ok: false, reason: 'taken' };
  }
  if (!isBuild(kind)) return { ok: false, reason: 'noKind' };
  if (who.inside || !map) return { ok: false, reason: 'inside' };
  if (!canSeePlayer(who.position, { x, y })) return { ok: false, reason: 'outOfSight' };
  if (!isConfirmed(kind) && !isBeside(who, { kind, x, y })) return { ok: false, reason: 'outOfReach' };
  // A lean-to goes over a straw bed, and straw into a lean-to that has none: each on the ground that the other holds.
  const under = kind === LEAN_TO ? openStrawAt(world.placed, x, y) : kind === STRAW_BED ? bareLeanToAt(world.placed, x, y) : undefined;
  if (under) {
    if (under.owner && under.owner.character !== who.human) return { ok: false, reason: 'notTheirs', kind: under.kind, owner: under.owner.name };
    return world.placed.has(placedId(kind, x, y)) ? { ok: false, reason: 'taken' } : { ok: true };
  }
  if (kind === LEAN_TO) return { ok: false, reason: 'noStraw' };
  const found = misfits(kind, { x, y }, { map, soil: world.soil });
  return found.length ? { ok: false, reason: 'misfit', kind, found } : { ok: true };
}

/** Whether someone is next to where something would be, or on it. */
const isBeside = (who: Actor, spot: Spot) => withinReach(who.position, { kind: spot.kind, cells: footprint(spot).map((cell) => [...cell]) });

/** The nearest cell in reach where it fits, north first of those as near, and the one they stand on last. */
export function spotInReach(town: Parameters<typeof planGround>[0], who: Actor, kind: string): { x: number; y: number } | undefined {
  if (isFitted(kind)) {
    const place = freePlace(town.world.placed, who, kind);
    return place.ok ? { x: place.x, y: place.y } : undefined;
  }
  if (isShelter(kind)) {
    // Over the straw, or into the lean-to, that is there for it.
    const there = [...town.world.placed.values()].find((p) => p.kind === (kind === LEAN_TO ? STRAW_BED : LEAN_TO) && !p.site && planGround(town, who, { kind, x: p.x, y: p.y }).ok);
    if (there || kind === LEAN_TO) return there && { x: there.x, y: there.y };
  }
  const [x, y] = [Math.round(who.position.x), Math.round(who.position.y)];
  const [w, h] = buildRow(kind)!.size;
  const around = Array.from({ length: (w + 2) * (h + 2) }, (_, i) => ({ x: x - w + (i % (w + 2)), y: y - h + Math.floor(i / (w + 2)) }));
  const far = (corner: { x: number; y: number }) => {
    const away = Math.min(...footprint({ kind, ...corner }).map(([cx, cy]) => Math.abs(cx - x) + Math.abs(cy - y)));
    return away || 9;
  };
  return around.sort((a, b) => far(a) - far(b)).find((cell) => planGround(town, who, { kind, ...cell }).ok);
}

/** The ground is held from now on, and is told of as a site. */
function holdGround(town: Town, playerId: string, { kind, x, y }: Spot): Placed {
  const who = town.playerOf(playerId)!;
  const leanTo = kind === STRAW_BED ? bareLeanToAt(town.world.placed, x, y) : undefined;
  const owner = buildRow(kind)!.owned && !leanTo && { character: who.human!, name: town.nameOf(playerId) };
  // Of what is in a house, the house says whose it is, and of straw in a lean-to, the lean-to.
  const site = addPlaced(town.world, { kind, x, y, ...(owner ? { owner } : {}), ...(isFitted(kind) ? { area: who.inside } : leanTo ? { area: leanTo.id } : {}), site: { brought: [], done: 0 } });
  // A site blocks nothing, so nobody has to make way.
  town.rejoin('opened');
  return site;
}

/** The game time that a piece takes someone, with a hammer or with bare hands. The time of a piece is with a mallet, the first hammer; a better one is faster by as much as it is better. */
export const hammerTime = (tool: 'hammer' | undefined, who: Pick<Actor, 'belt'>, spirits: InSpirits) =>
  workTime(tool ? (PIECE_MS * TIERS.wooden.speed) / toolSpeed(who, 'hammering') : PIECE_MS, spirits);
/** The game time that the next piece of a building takes someone. */
export const pieceTime = (kind: string, who: Pick<Actor, 'belt'>, spirits: InSpirits) => hammerTime(buildRow(kind)!.tool, who, spirits);

/** Which they mean: the nearest that they may. */
function downTarget(town: Town, playerId: string) {
  const hands = handsOf(town, playerId);
  return hands.ok ? planTakeDown(town.things, town.world.placed, hands.who, (id) => isInUse(town, id, playerId)) : hands;
}
/** What someone would take down. Of it as it was, for the town's own log: what it is, whose, and whether it was a site. */
function downPlan(town: Town, playerId: string) {
  const plan = downTarget(town, playerId);
  if (!plan.ok) return plan;
  const { kind: what, site } = town.world.placed.get(plan.thing.id)!;
  const left = mustEmpty(town, plan.thing.id);
  if (left.length) return { ok: false as const, reason: 'notEmpty' as const, kind: what, left };
  return { ...plan, what, owner: ownerOf(town.world.placed, plan.thing)?.character, site: !!site };
}

type WorkPlan = { ok: true; thingId: string } | { ok: true; hold: Spot; put: { kind: string; count: number } };
const spotArgs = { kind: v.string(), x: v.number(), y: v.number() };

export const buildCommands = {
  // Holds the ground for something; it is a site of theirs, or nobody's.
  placeSite: answeredAtOnce({
    args: { playerId: v.string(), ...spotArgs },
    plan: (town, { playerId, ...spot }) => {
      const hands = handsOf(town, playerId);
      return hands.ok ? planGround(town, hands.who, spot) : hands;
    },
    apply: (town, { playerId, ...spot }) => void holdGround(town, playerId, spot),
    refusal: (spot, plan) => groundRefusal(plan, spot),
  }),
  // Works on the site `thingId`. Or, of what is built with bare hands (`site`): holds the ground, puts what they carry of it
  // there, and begins, all in one, so that it is done whole or not at all.
  work: answeredAtOnce({
    args: { playerId: v.string(), thingId: v.optional(v.string()), site: v.optional(v.object(spotArgs)), because: v.optional(v.string()), ...inSpirits },
    plan: (town, { playerId, thingId, site }): WorkPlan | Refused<WorkRefusedAt> | Refused<GroundRefused> | Extract<ReturnType<typeof handsOf>, { ok: false }> => {
      const hands = handsOf(town, playerId);
      if (!hands.ok) return hands;
      const { who } = hands;
      if (thingId !== undefined && who.crafting?.doing === 'building' && who.crafting.thingId === thingId) return { ok: false, reason: 'already' };
      if (town.inTalk(playerId)) return { ok: false, reason: 'talking' };
      if (!site) {
        const plan = planWork(town.things, town.world.placed, who, (p) => p.id === thingId);
        return plan.ok ? { ok: true, thingId: plan.thing.id } : plan;
      }
      const ground = planGround(town, who, site);
      if (!ground.ok) return ground;
      const put = who.carrying && Math.min(who.carrying.count, wantsOf({ kind: site.kind, site: { brought: [], done: 0 } }, who.carrying.kind));
      return !put || buildRow(site.kind)!.tool ? { ok: false, reason: 'noMaterials', at: { kind: site.kind } } : { ok: true, hold: site, put: { kind: who.carrying!.kind, count: put } };
    },
    apply: (town, { playerId, because, spirits }, plan) => {
      const who = town.playerOf(playerId)!;
      if ('hold' in plan) {
        const { id } = holdGround(town, playerId, plan.hold);
        bring(town.world.placed, id, plan.put.kind, plan.put.count);
        const left = who.carrying!.count - plan.put.count;
        if (left) who.carrying = { ...who.carrying!, count: left };
        else delete who.carrying;
      }
      const id = 'hold' in plan ? placedId(plan.hold.kind, plan.hold.x, plan.hold.y) : plan.thingId;
      const { kind } = town.world.placed.get(id)!;
      const { cells } = town.things.find((t) => t.id === id)!;
      const mood = spirits ? { spirits } : {};
      return beginWork(town, playerId, { doing: 'building', thingId: id, what: kind, done: 0, left: pieceTime(kind, who, mood), ...mood }, { because, towards: nearestCell({ cells }, who.position).cell });
    },
    refusal: ({ playerId, site }, plan, town) => ('kind' in plan || !isWorkReason(plan) ? groundRefusal(plan as GroundRefused, site!) : workRefusal(plan, town.playerOf(playerId))),
  }),
  // The site is gone, and all that was brought lies there; or what stands is, and half of what it was built of does. Whose it is has emptied it; what was in an abandoned one is lost.
  takeDown: aimedAtOnce({
    args: { playerId: v.string() },
    stores: (town, { playerId }) => {
      const plan = downTarget(town, playerId);
      return plan.ok ? [plan.thing.id, ...fittingsOf(town.world.placed, plan.thing.id).map((p) => p.id)] : [];
    },
    plan: (town, { playerId }) => downPlan(town, playerId),
    apply: (town, { playerId }, { thing: { id } }) => {
      const { formerly, kind } = town.world.placed.get(id)!;
      const isTheirs = formerly === undefined || formerly === town.playerOf(playerId)!.human;
      return [...takeDown(town, id), ...(isTheirs ? [] : [{ what: 'pulledDown' as const, character: formerly, id, kind }])];
    },
    applied: (game, { playerId }, { thing: { id }, what, owner, site }) => game.log({ kind: 'pulledDown', ...doer(game, playerId), what, thing: id, ...(site ? { site: true as const } : {}), ...(owner ? { owner } : {}) }),
    refusal: (_, plan) => takeDownRefusal(plan),
  }),
};

const WORK_REASONS = ['already', 'talking', 'none', 'noMaterials', 'noHammer'];
const isWorkReason = (plan: { reason: string }): plan is WorkRefusedAt => WORK_REASONS.includes(plan.reason);
