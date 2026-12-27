// For tests only (not deployed, as its name has more than one dot): the ground about someone drawn from what `look` tells
// them alone (town-zy8.7), as one who reads it would draw it, to hold against the ground as it is. Only the shapes are read,
// never the cells that are sent beside them.
import { Cells, parseShape } from './cells';

/** On each cell, "x,y", all that is there. */
export type Drawn = Map<string, Set<string>>;

export function mark(drawn: Drawn, cells: Cells, what: string) {
  for (const [x, y] of cells) drawn.set(`${x},${y}`, (drawn.get(`${x},${y}`) ?? new Set()).add(what));
}

/** The cells of a `where`: "(30, 16)", or a shape. */
export function cellsOf(where: string): Cells {
  const point = /^\((\d+), (\d+)\)$/.exec(where);
  const cells = point ? [[Number(point[1]), Number(point[2])]] : parseShape(where);
  if (!cells?.length) throw new Error(`No cells are told by "${where}"`);
  return cells;
}

type Told = { where: string };
type Reply = {
  players: Array<Told & { name: string }>;
  things: Array<Told & { kind: string; name?: string; parts?: Array<Told & { text: string }> }>;
  places: Array<Told & { name: string }>;
  mine: Array<Told & { what: string }>;
  water?: string;
  trees?: string;
};

/** All that a reply of `look` tells of, drawn. */
export function drawnFrom({ players, things, places, mine, water, trees }: Reply): Drawn {
  const drawn: Drawn = new Map();
  for (const p of players) mark(drawn, cellsOf(p.where), p.name);
  for (const t of things) {
    // Water in view is told as one shape, and its nearest cell as a thing besides.
    if (t.kind === 'water') continue;
    mark(drawn, cellsOf(t.where), t.name ?? t.kind);
    for (const part of t.parts ?? []) mark(drawn, cellsOf(part.where), part.text);
  }
  for (const p of places) mark(drawn, cellsOf(p.where), p.name);
  for (const m of mine) mark(drawn, cellsOf(m.where), m.what);
  if (water) mark(drawn, cellsOf(water), 'open water');
  if (trees) mark(drawn, cellsOf(trees), 'a tree');
  return drawn;
}
