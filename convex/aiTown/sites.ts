// The places where something is being built, as whoever is next to one has them (town-beo.4): which they would work on or take
// down, and what one says of itself. It is asked by `look` (tellers.ts) as well as by the commands (buildCommands.ts), so it
// imports nothing that needs what is placed or the engine.
import type { Actor } from './actor';
import { buildRow, stageOf, wantsOf, whyNoWork } from './building';
import { BUILDING_SITE } from './builds';
import { ownerOf as whoseIs } from './homes';
import { thingsInReach } from './containers';
import { aThing, capital, listNames } from './names';
import type { Placed } from './placed';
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

/** Which site someone would take down: the nearest in reach that is theirs, or nobody's. */
export function planTakeDown(things: ThingDef[], placed: AllPlaced, who: Actor): { ok: true; thing: ThingDef } | Refused<{ reason: 'none' } | { reason: 'notYours'; by: string }> {
  const sites = sitesInReach(things, who).filter((t) => placed.has(t.id));
  const ownerOf = ({ id }: ThingDef) => whoseIs(placed, placed.get(id)!);
  const thing = sites.find((t) => !ownerOf(t) || ownerOf(t)!.character === who.human);
  if (thing) return { ok: true, thing };
  return sites.length ? { ok: false, reason: 'notYours', by: ownerOf(sites[0])!.name } : { ok: false, reason: 'none' };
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
