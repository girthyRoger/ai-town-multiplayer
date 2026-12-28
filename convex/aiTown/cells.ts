// How the cells of the map are told, and read (town-zy8). The only place that makes text of cells, or cells of text.
//
// One cell is a point, "(30, 16)", and what a player types is x first too: "38-42 20-22" is a box, as
// `town move <x> <y>` is a cell. A shape is told row by row, "20: 38, 41-42; 21: 38-42": in row 20 the cells
// x = 38 and 41 to 42, in row 21 those from 38 to 42. Rows that touch and are alike are told as one: "15-19: 37-41".

import type { Point } from '../util/types';

/** Cells as the map has them: [x, y] each. */
export type Cells = ReadonlyArray<readonly number[]>;
/** Both ends are in it. */
export type Box = { x0: number; y0: number; x1: number; y1: number };
/** From, to: both in it. */
type Range = [number, number];

/** "(30, 16)" */
export const cellText = ({ x, y }: Point) => `(${Math.round(x)}, ${Math.round(y)})`;

const rangeText = ([from, to]: Range) => (from === to ? `${from}` : `${from}-${to}`);

/** "38" or "38-42", the lower first. */
function parseRange(text: string): Range | undefined {
  const ends = /^(\d+)(?:-(\d+))?$/.exec(text);
  if (!ends) return undefined;
  const [from, to] = [Number(ends[1]), Number(ends[2] ?? ends[1])];
  return from <= to ? [from, to] : undefined;
}

/** The runs of numbers next to each other. */
function runsOf(numbers: Iterable<number>): Range[] {
  const runs: Range[] = [];
  for (const n of [...numbers].sort((a, b) => a - b)) {
    const last = runs.at(-1);
    if (last && n === last[1] + 1) last[1] = n;
    else runs.push([n, n]);
  }
  return runs;
}

/** "20: 38, 41-42; 21: 38-42"; of no cells, ''. */
export function shapeText(cells: Cells): string {
  const rows = new Map<number, Set<number>>();
  for (const [x, y] of cells) rows.set(y, (rows.get(y) ?? new Set()).add(x));
  const told: Array<{ ys: Range; xs: string }> = [];
  for (const [y, row] of [...rows].sort(([a], [b]) => a - b)) {
    const xs = runsOf(row).map(rangeText).join(', ');
    const last = told.at(-1);
    if (last && last.ys[1] === y - 1 && last.xs === xs) last.ys[1] = y;
    else told.push({ ys: [y, y], xs });
  }
  return told.map(({ ys, xs }) => `${rangeText(ys)}: ${xs}`).join('; ');
}

/** Where something is: "(30, 16)" of one cell, else its shape. */
export function whereText(cells: Cells): string {
  const [first] = cells;
  return first && cells.every(([x, y]) => x === first[0] && y === first[1]) ? cellText({ x: first[0], y: first[1] }) : shapeText(cells);
}

const SHAPE = /(?<![\d-])\d+(?:-\d+)?: \d+(?:-\d+)?(?:, \d+(?:-\d+)?)*(?:; \d+(?:-\d+)?: \d+(?:-\d+)?(?:, \d+(?:-\d+)?)*)*/;
const KEY = '(rows y: columns x)';
/** A reply that tells shapes, with how they are read after the first of them, once. One that tells none stays as it is. */
export const keyed = (text: string) => (text.includes(KEY) ? text : text.replace(SHAPE, `$& ${KEY}`));
/** To someone who may have typed a cell as a shape has it, its row first: the cell they may have meant. */
export const didYouMean = (cell: Point) => `Did you mean ${cellText(cell)}? Cells are written (x, y); a shape's rows are y.`;

/** The cells of a box, row by row. It can be as large as a player types it: cut one from a player to the map first. */
export function boxCells({ x0, y0, x1, y1 }: Box): Cells {
  const cells: number[][] = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) cells.push([x, y]);
  return cells;
}

/**
 * A box as a player types it, x first: "38-42 20-22", or "38 20" for one cell. One copied out of `look`, which tells shapes y
 * first, is taken too: "20-22: 38-42". Undefined: it is none.
 */
export function parseBox(text: string): Box | undefined {
  const [first, second, ...more] = text.trim().split(/\s+/);
  const [xs, ys] = (first.endsWith(':') ? [second, first.slice(0, -1)] : [first, second]).map((range) => parseRange(range ?? ''));
  return xs && ys && !more.length ? { x0: xs[0], y0: ys[0], x1: xs[1], y1: ys[1] } : undefined;
}
/** A box as it is typed: the inverse of `parseBox`. */
export const boxText = ({ x0, y0, x1, y1 }: Box) => `${rangeText([x0, x1])} ${rangeText([y0, y1])}`;

/** The cells of a shape, row by row: the inverse of `shapeText`. Undefined for anything it would not tell. */
export function parseShape(text: string): Cells | undefined {
  const cells: Array<Cells[number]> = [];
  for (const row of text ? text.split('; ') : []) {
    const [ys, xs, ...more] = row.split(': ');
    const [rows, runs] = [parseRange(ys), (xs ?? '').split(', ').map(parseRange)];
    if (!rows || more.length || !runs.every((run): run is Range => !!run)) return undefined;
    for (let y = rows[0]; y <= rows[1]; y++) for (const [x0, x1] of runs) cells.push(...boxCells({ x0, x1, y0: y, y1: y }));
  }
  return shapeText(cells) === text ? cells : undefined;
}
