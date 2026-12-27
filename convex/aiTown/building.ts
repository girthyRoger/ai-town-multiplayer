// Raising what players build (epics town-p59, town-b4k, town-beo): from ground that is held to what stands there. A site
// takes what the thing is built of, brought by anyone, piece by piece; each log or plank there is a piece of work, for anyone
// with a hammer, or, of a campfire and a workbench, with bare hands. The work is the site's, so it is kept when someone
// stops, and two get it done in half the time.
//
// Nobody is told what a building takes, here or in a refusal: that is in the books. A site says what has been brought to it
// and how much of that is worked in, and whether it wants more.
//
// The rules here work on plain data, as in stacks.ts, so the engine and the player API decide in the same way. What takes
// goods asks them (containers.ts), so they import nothing that asks that. The commands are in buildCommands.ts, a site as
// whoever is beside it has it in sites.ts, what players are told in buildText.ts, and what the engine does in raising.ts.
import type { Actor } from './actor';
import { toolFor } from './belt';
import { BUILDS, Build } from './builds';
import { DAY_MS } from './clock';
import { FIRE_PIT } from './fires';
import { FITTINGS } from './fittings';
import type { Placed } from './placed';

/** Game time to work one piece in, with a mallet, or with bare hands where they will do, in a neutral mood: 10 town minutes. A trial number. */
export const PIECE_MS = DAY_MS / 144;
/** What a piece costs whoever works it in, of their energy. A trial number. */
export const PIECE_ENERGY = 0.5;
/** Game time after which a site that nobody works on or brings anything to is gone, and a campfire that has not burned. */
export const LAPSES_AFTER = DAY_MS;

// What holds a building together, or is fitted into it, and is no work of its own: it has to be there before the last piece.
export const FASTENS: ReadonlySet<string> = new Set(['nails', 'copper blade']);

/** What is built into a building that stands, at the places its room has for it (homes.ts): a bed, a chest. */
export const isFitted = (kind: string) => !!FITTINGS[kind]?.takes && !Object.hasOwn(BUILDS, kind);
/** The row of anything that players build: what is fitted into a house is hammered together as a building is. undefined: nobody builds it. */
export const buildRow = (kind: string): Build | undefined => (Object.hasOwn(BUILDS, kind) ? BUILDS[kind] : isFitted(kind) ? { ...FITTINGS[kind], takes: FITTINGS[kind].takes!, tool: 'hammer' } : undefined);
/** All the kinds of thing that players build. */
export const buildKinds = () => [...Object.keys(BUILDS), ...Object.keys(FITTINGS).filter(isFitted)];

type Built = Pick<Placed, 'kind' | 'site'>;
type Counts = Array<{ kind: string; count: number }>;
const pieces = (counts: Counts) => counts.reduce((sum, { kind, count }) => sum + (FASTENS.has(kind) ? 0 : count), 0);
const takesOf = (kind: string): Counts => Object.entries(buildRow(kind)?.takes ?? {}).map(([material, count]) => ({ kind: material, count }));
const broughtTo = ({ site }: Built, material: string) => site?.brought.find((b) => b.kind === material)?.count ?? 0;

/** What a kind of building is made of but for what fastens it: its logs, or its planks. */
export const bodyOf = (kind: string) => takesOf(kind).find(({ kind: material }) => !FASTENS.has(material))!;
/** The pieces of work in a kind of building. */
export const piecesOf = (kind: string) => pieces(takesOf(kind));
/** The kind of building a player means by a name, in any case. */
export const buildCalled = (name: string): string | undefined => {
  const asked = name.trim().toLowerCase().replace(/^(a|an|the)\s+/, '');
  return buildKinds().find((kind) => buildRow(kind)!.names.includes(asked));
};
/** Whether its ground is held only once it is asked for a second time: a building's. */
export const isConfirmed = (kind: string) => buildRow(kind)?.classId !== undefined;

/** The cells of a building's door, in its bottom row, and the one in front that it is entered from; undefined: it has none. */
export function doorstep({ kind, x, y }: { kind: string; x: number; y: number }) {
  const { size: [, h], door } = buildRow(kind)!;
  return door && { door: door.map((column) => [x + column, y + h - 1]), front: { x: x + door[0], y: y + h } };
}

// ---------------------------------------------------------------------------
// What is brought
// ---------------------------------------------------------------------------

/** How much more of a material a site takes; 0: it has no use for it. Never told. */
export const wantsOf = (placed: Built | undefined, material: string) =>
  placed?.site ? Math.max(0, (buildRow(placed.kind)?.takes[material] ?? 0) - broughtTo(placed, material)) : 0;
const hasAll = (placed: Built) => takesOf(placed.kind).every(({ kind: material }) => !wantsOf(placed, material));

type AllPlaced = Map<string, Placed>;
const change = (placed: AllPlaced, id: string, site: NonNullable<Placed['site']>) => placed.set(id, { ...placed.get(id)!, site, idleFor: 0 });

/** So much is at the site from now on. It stays, whoever brought it. */
export function bring(placed: AllPlaced, id: string, material: string, count: number) {
  const thing = placed.get(id)!;
  const { brought, done } = thing.site!;
  const others = brought.filter((b) => b.kind !== material);
  change(placed, id, { brought: [...others, { kind: material, count: broughtTo(thing, material) + count }], done });
}

// ---------------------------------------------------------------------------
// The work
// ---------------------------------------------------------------------------

/** Whether there is a piece to work in: one that was brought, and for the last, all else as well. */
export const isWorkable = (placed: Built) => {
  if (!placed.site || !buildRow(placed.kind)) return false;
  const { brought, done } = placed.site;
  return done < pieces(brought) && (done + 1 < piecesOf(placed.kind) || hasAll(placed));
};

/** Why someone at a site can't work on it; undefined: they can. */
export function whyNoWork(placed: Built, who: Pick<Actor, 'belt'>): 'noMaterials' | 'noHammer' | undefined {
  if (!isWorkable(placed)) return 'noMaterials';
  return buildRow(placed.kind)!.tool && !toolFor(who, 'hammering') ? 'noHammer' : undefined;
}

/** A piece is worked in. Whether it was the last: then it is to stand. */
export function workPiece(placed: AllPlaced, id: string): boolean {
  const { kind, site } = placed.get(id)!;
  change(placed, id, { ...site!, done: site!.done + 1 });
  return site!.done + 1 >= piecesOf(kind);
}

/** How far something is built, as the page draws it and players are told it: by the share of its pieces that are worked in. */
export type Stage = 'marked' | 'frame' | 'walls' | 'standing';
export function stageOf({ kind, site }: Built): Stage {
  if (!site) return 'standing';
  const share = site.done / piecesOf(kind);
  return share < 1 / 4 ? 'marked' : share < 1 / 2 ? 'frame' : 'walls';
}

/** Whether nobody cared for it for so long that it is gone now: a site, or a campfire. */
export const isLapsed = ({ kind, site, idleFor }: Pick<Placed, 'kind' | 'site' | 'idleFor'>) => (!!site || kind === FIRE_PIT) && idleFor >= LAPSES_AFTER;
