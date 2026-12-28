// The town's soil and its fields (town-8lk.9). Soil belongs to whoever tilled it, and a field is one owner's cells that
// touch side by side: it grows as they till beside it, two of theirs become one as they join, and it shrinks or
// splits as cells turn back to grass. A cell's state is in soil.ts, and the work done on it in farming.ts.
//
// The rules here work on plain data, as in stacks.ts, so the engine and the player API (which
// answers before the engine has applied the command) decide in the same way.

import { Point } from '../util/types';
import type { Actor } from './actor';
import type { Cells } from './cells';
import { capital } from './names';
import { CROPS, Owner, Plot, SOIL_WORDS, Who, cropOf, isBare, pass, plotId, soilWord, thirst, waits } from './soil';
import { some } from './stacks';
import { sightRange } from './vision';
import type { WitheredHappened } from './withered';

// Its id is that of its northernmost cell, of those the westernmost.
export type Field = { id: string; owner?: Owner; plots: Plot[] };

type Spot = { x: number; y: number };
/** The four cells that touch one side by side. */
export const besideOf = ({ x, y }: Spot): Spot[] => [[0, -1], [-1, 0], [1, 0], [0, 1]].map(([dx, dy]) => ({ x: x + dx, y: y + dy }));
/** A cell and the eight around it. */
export const aroundOf = ({ x, y }: Spot): Spot[] => [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => ({ x: x + dx, y: y + dy })));
/** Whether two cells are one's own: soil that is nobody's is no one field with any other's. */
const sameOwner = (a: Plot, b: Plot) => a.owner?.character === b.owner?.character;
/** The cells of a field that touch one of it side by side, whatever is on them. */
const touching = (soil: ReadonlyMap<string, Plot>, plot: Plot): Plot[] =>
  besideOf(plot).map(({ x, y }) => soil.get(plotId(x, y))).filter((p): p is Plot => !!p && sameOwner(p, plot));

/**
 * All the tilled soil of the town, by cell. Which cells make up a field is asked for every player and every step, and
 * changes only as a cell is tilled or turns to grass: it is worked out then, here, whoever changed it.
 */
export class Soil extends Map<string, Plot> {
  private known?: { fields: Field[]; of: Map<string, Field> };

  static of(plots: Iterable<Plot>): Soil {
    const soil = new Soil();
    for (const p of plots) soil.set(p.id, p);
    return soil;
  }
  set(id: string, plot: Plot) {
    if (this.get(id) !== plot) this.known = undefined;
    return super.set(id, plot);
  }
  delete(id: string) {
    if (this.has(id)) this.known = undefined;
    return super.delete(id);
  }
  clear() {
    this.known = undefined;
    super.clear();
  }

  private index() {
    if (this.known) return this.known;
    const of = new Map<string, Field>();
    const fields: Field[] = [];
    for (const first of [...this.values()].sort((a, b) => a.y - b.y || a.x - b.x)) {
      if (of.has(first.id)) continue;
      const field: Field = { id: first.id, ...(first.owner ? { owner: first.owner } : {}), plots: [first] };
      of.set(first.id, field);
      for (const plot of field.plots) {
        for (const next of touching(this, plot)) {
          if (of.has(next.id)) continue;
          of.set(next.id, field);
          field.plots.push(next);
        }
      }
      fields.push(field);
    }
    return (this.known = { fields, of });
  }
  /** The fields, northernmost first. */
  fields(): Field[] {
    return this.index().fields;
  }
  /** The field a cell is in. */
  fieldOf(plotId: string): Field | undefined {
    return this.index().of.get(plotId);
  }
}

/** Game time passing over the soil. It answers which of someone's crops withered, each as it was. */
export function tickSoil(soil: Soil, dt: number): WitheredHappened[] {
  const withered = new Map<string, Plot[]>();
  for (const plot of soil.values()) {
    const next = pass(plot.cell, dt);
    // The soil it was in may be grass already.
    if (plot.owner && !isBare(plot.cell) && (!next || isBare(next))) withered.set(plot.owner.character, [...(withered.get(plot.owner.character) ?? []), { ...plot }]);
    if (next) plot.cell = next;
    else soil.delete(plot.id);
  }
  return [...withered].map(([character, plots]) => ({ what: 'withered' as const, character, plots }));
}

/** What reaping a cell would give, as the soil is now. */
export const yieldOf = (soil: Soil, plot: Plot) => CROPS[cropOf(plot.cell)!].yields(touching(soil, plot).length);

type Viewer = Pick<Actor, 'position' | 'inside'>;
/** The cell someone stands on. */
export const cellOf = ({ x, y }: Point): Spot => ({ x: Math.round(x), y: Math.round(y) });
/** Whether a cell can be worked from where someone is: their own, and the 8 around it. */
export const reaches = (from: Point, { x, y }: Spot) => Math.max(Math.abs(x - Math.round(from.x)), Math.abs(y - Math.round(from.y))) <= 1;
export const distanceTo = (from: Point, p: Spot) => Math.hypot(p.x - from.x, p.y - from.y);

/** Whether they can see any of some cells of soil, which lie together. */
export function seesSoil({ position, inside }: Viewer, cells: Cells): boolean {
  if (inside) return false;
  const range = sightRange(0, cells.length);
  return cells.some(([x, y]) => distanceTo(position, { x, y }) <= range);
}

/**
 * The fields a player can see. Soil lies flat, so it is seen from as far as a stack, and a larger field from further.
 * With any of it in view they are told of the whole field. There is none in a room.
 */
export function fieldsInView(soil: Soil, who: Viewer): Field[] {
  return soil.fields().filter(({ plots }) => seesSoil(who, plots.map(({ x, y }) => [x, y])));
}

/** Whether a ripe crop of a kind is in a field in a player's view. */
export const seesRipe = (soil: Soil, who: Viewer, crop: string) =>
  fieldsInView(soil, who).some((f) => f.plots.some(({ cell }) => cell.is === 'ripe' && cell.crop === crop));

/** The soil within a player's reach (their cell and the 8 around it), nearest first, ties north first. */
export function soilInReach(soil: Soil, who: Viewer): Plot[] {
  if (who.inside) return [];
  return aroundOf(cellOf(who.position))
    .map(({ x, y }) => soil.get(plotId(x, y)))
    .filter((p): p is Plot => !!p)
    .sort(nearestTo(who.position));
}

/** Nearest first, ties north first and then west. */
export const nearestTo = (from: Point) => (a: Spot, b: Spot) =>
  distanceTo(from, a) - distanceTo(from, b) || a.y - b.y || a.x - b.x;

export const isOwn = (plot: { owner?: Owner }, who: Pick<Actor, 'human'>) => !!plot.owner && plot.owner.character === who.human;

/** "your field", "Rowan's field", "a field that is nobody's". `noun`: for more of one owner's than one, "your other field". */
export const fieldName = ({ owner }: { owner?: Owner }, who?: Pick<Actor, 'human'>, noun: 'field' | 'fields' | 'other field' | 'other fields' = 'field') =>
  !owner ? "a field that is nobody's" : who && isOwn({ owner }, who) ? `your ${noun}` : `${owner.name}'s ${noun}`;

/** Of a field of another's, who allows it (permissions.ts). */
export const MAY_WORK = ' You may work here.';

/** Who did something to the soil, as someone is told: "you", or their name. */
export const doneBy = ({ character, name }: Who, who?: Pick<Actor, 'human'>) => (who?.human === character ? 'you' : name);

const WAITING = 'waiting for water';
/** Some of a field's cells that are told as one: how many, at what, of which crop (none: bare), and who watered those that grow. */
export type FieldPart = { count: number; what: string; crop?: string; by?: string; plots: Plot[] };
/** A field's cells as they are told, in the order of SOIL_WORDS, and those that wait for water last. */
export function fieldParts({ plots }: Field, who?: Pick<Actor, 'human'>): FieldPart[] {
  const parts = new Map<string, FieldPart & { rank: number }>();
  for (const plot of plots) {
    const { cell } = plot;
    const word = soilWord(cell);
    const what = waits(cell) ? WAITING : word;
    const crop = cropOf(cell);
    const by = cell.is === 'growing' && cell.by ? doneBy(cell.by, who) : undefined;
    const key = JSON.stringify([what, crop, by]);
    const part = parts.get(key) ?? { count: 0, what, ...(crop ? { crop } : {}), ...(by ? { by } : {}), plots: [], rank: waits(cell) ? SOIL_WORDS.length : SOIL_WORDS.indexOf(word) };
    parts.set(key, { ...part, count: part.count + 1, plots: [...part.plots, plot] });
  }
  return [...parts.values()].sort((a, b) => a.rank - b.rank).map(({ rank: _, ...part }) => part);
}

/** What is in a field, without whose it is: "12 cells: 8 growing, watered by Clover; 4 waiting for water." */
export function unnamedFieldText(field: Field, who?: Pick<Actor, 'human'>): string {
  const parts = fieldParts(field, who);
  const several = new Set(parts.flatMap(({ crop }) => crop ?? [])).size > 1;
  const told = parts.map(({ count, what, crop, by }) => `${count}${several && crop ? ` of ${some(crop)}` : ''} ${what}${wateredBy(by)}`);
  return `${cellsText(field)}: ${told.join('; ')}.${runningLow(field)}`;
}
const wateredBy = (by: string | undefined) => (by ? `, watered by ${by}` : '');
function runningLow({ plots }: Field): string {
  const low = plots.filter(({ cell }) => !waits(cell) && thirst(cell) !== undefined).length;
  return low ? ` ${low} of the watered cells ${low === 1 ? 'is' : 'are'} running low.` : '';
}

/**
 * A field in words, for someone who sees it: "Rowan's field, 12 cells: 8 growing, watered by Clover; 4 waiting for water."
 * Where several crops grow in it, each is named: "8 of potatoes growing". After those that wait come the watered cells that
 * could take water now too (`thirst`): "3 of the watered cells are running low." So it says all that `water` would do.
 */
export const fieldText = (field: Field, who?: Pick<Actor, 'human'>) => `${capital(fieldName(field, who))}, ${unnamedFieldText(field, who)}`;

/** Of one's own field, which is told part by part (town-zy8.2), what no part says: "13 cells. 3 of the watered cells are running low." */
export const ownFieldText = (field: Field) => `${cellsText(field)}.${runningLow(field)}`;
/** What grows where in a field: "ripe wheat", "potatoes waiting for water", "bare soil". Every cell is in one of them. */
export function partsByCells(field: Field, who: Pick<Actor, 'human'>): Array<{ text: string; cells: Cells }> {
  return fieldParts(field, who).map(({ what, crop, by, plots }) => ({
    text: `${crop ? (AFTER_CROP.includes(what) ? `${some(crop)} ${what}` : `${what} ${some(crop)}`) : BARE_SOIL[what]}${wateredBy(by)}`,
    cells: plots.map(({ x, y }) => [x, y]),
  }));
}
// The states said after the crop, "wheat turning gold", and not before it, "ripe wheat"; and of soil with none in it.
const AFTER_CROP = [WAITING, 'turning gold', 'in flower'];
const BARE_SOIL: Record<string, string> = { bare: 'bare soil', 'growing over': 'bare soil growing over' };
/** "1 cell", "12 cells". */
export const cellsText = ({ plots }: Pick<Field, 'plots'>) => (plots.length === 1 ? '1 cell' : `${plots.length} cells`);
