// The places where something is being built, as whoever is next to one has them (town-beo.4): which they would work on or take
// down, and what one says of itself. It is asked by `look` (tellers.ts) as well as by the commands (buildCommands.ts), so it
// imports nothing that needs what is placed or the engine.
import type { Actor } from './actor';
import { buildRow, stageOf, wantsOf, whyNoWork } from './building';
import { BUILDING_SITE, BUILDS, isBuild } from './builds';
import { ownerOf as whoseIs } from './homes';
import { thingsInReach } from './containers';
import { FIRE_PIT } from './fires';
import { aThing, capital, listNames } from './names';
import type { Placed } from './placed';
import type { Inside } from './takeDown';
import { some, told } from './stacks';
import type { ThingDef } from './things';

type Refused<Why> = { ok: false } & Why;
export type WorkRefusedAt = { reason: 'already' | 'talking' | 'none' | NonNullable<ReturnType<typeof whyNoWork>> };

type AllPlaced = ReadonlyMap<string, Placed>;
/** The sites someone is next to, nearest first. */
export const sitesInReach = (things: ThingDef[], who: Actor) => thingsInReach(things, who, (kind) => kind === BUILDING_SITE);

/** Which site someone would work on: the nearest in reach that they can. `isWanted`: which will do. */
export function planWork(things: ThingDef[], placed: AllPlaced, who: Actor, isWanted: (site: Placed) => boolean = () => true): { ok: true; thing: ThingDef } | Refused<WorkRefusedAt> {
  const sites = sitesInReach(things, who).filter((t) => placed.has(t.id) && isWanted(placed.get(t.id)!));
  if (!sites.length) return { ok: false, reason: 'none' };
  const why = sites.map((t) => whyNoWork(placed.get(t.id)!, who));
  const first = why.indexOf(undefined);
  return first < 0 ? { ok: false, reason: why[0]! } : { ok: true, thing: sites[first] };
}

/** Why nothing is taken down: none is in reach, what is belongs to another, someone sleeps or works in it, or something is still in what is theirs. `site`: it is not built yet. */
export type TakeDownRefused = { reason: 'none' } | { reason: 'notYours'; by: string; kind: string; site: boolean } | { reason: 'inUse'; kind: string } | { reason: 'notEmpty'; kind: string; left: Inside[] };
// A campfire is nobody's as it is built, and not as it was left: it goes by itself, a day after its last log.
const canGoDown = (kind: string) => kind === BUILDING_SITE || (kind !== FIRE_PIT && isBuild(kind));
/**
 * What someone would take down: the nearest in reach that is theirs, or nobody's, a site or what stands; what stands is
 * nobody's once it was given up (upkeep.ts). `isInUse`: whether another sleeps or works in it.
 */
export function planTakeDown(things: ThingDef[], placed: AllPlaced, who: Actor, isInUse: (id: string) => boolean = () => false): { ok: true; thing: ThingDef } | Refused<TakeDownRefused> {
  const near = thingsInReach(things, who, canGoDown).filter((t) => placed.has(t.id));
  const ownerOf = ({ id }: ThingDef) => whoseIs(placed, placed.get(id)!);
  const theirs = near.filter((t) => !ownerOf(t) || ownerOf(t)!.character === who.human);
  const thing = theirs.find((t) => !isInUse(t.id));
  if (thing) return { ok: true, thing };
  if (theirs.length) return { ok: false, reason: 'inUse', kind: placed.get(theirs[0].id)!.kind };
  if (!near.length) return { ok: false, reason: 'none' };
  const { kind, site } = placed.get(near[0].id)!;
  return { ok: false, reason: 'notYours', by: ownerOf(near[0])!.name, kind, site: !!site };
}

// ---------------------------------------------------------------------------
// Words
// ---------------------------------------------------------------------------

const nameOf = (kind: string) => buildRow(kind)!.names[0];
/** "Bram's building site (a smithy)" */
const siteName = ({ kind, owner }: Pick<Placed, 'kind' | 'owner'>, mine: boolean) => `${mine ? 'your' : owner ? `${owner.name}'s` : 'a'} ${BUILDING_SITE} (${aThing(nameOf(kind))})`;

/** What a site says of itself: whose it is, what has been brought and worked in, and whether it wants more. `mine`: it is the one's who is told. */
export function siteText(placed: Pick<Placed, 'kind' | 'owner' | 'site'>, mine: boolean): string {
  const { brought, done } = placed.site!;
  const wants = Object.keys(buildRow(placed.kind)!.takes).some((material) => wantsOf(placed, material));
  const there = brought.length ? `${listNames([...brought].sort((a, b) => b.count - a.count).map((b) => told(b)))} brought, ${done || 'none'} worked in` : 'nothing brought yet';
  return `${capital(siteName(placed, mine))}: ${there}. ${wants ? 'It wants more.' : 'All it wants is there.'}`;
}

/** A site as `look` and `put` tell of it: how far it is built, and what it says of itself. `character`: who is told. */
export function siteTold(placed: AllPlaced, id: string, character: string | undefined) {
  const site = placed.get(id)!;
  const owner = whoseIs(placed, site);
  return { state: stageOf(site), text: siteText({ ...site, owner }, !!owner && owner.character === character) };
}

/** Of goods that a site has no use for, now or ever; which it is, is not told. */
export const noUseText = (what: string) => `The building site has no use for ${some(what)}.`;
