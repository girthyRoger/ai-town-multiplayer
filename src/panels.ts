import { BOARD, BOOKSHELF } from '../convex/aiTown/board';
import { STAND } from '../convex/aiTown/buyers';
import { WINDMILL } from '../convex/aiTown/crafting';
import { FIRE_PIT, OVEN } from '../convex/aiTown/fires';
import { CHEST } from '../convex/aiTown/stores';
import type { ThingDef } from '../convex/aiTown/things';
import type { Point } from '../convex/util/types';

// The things a tap opens a panel for (town-3fb.9, town-8lk.17), and where on the map each is tapped. What is in the panels is in
// components/ThingPanels.tsx.

type Box = { x: number; y: number; w: number; h: number };
type Panel = {
  title: string;
  /** How many rows it is drawn on above the cells it blocks. */
  rowsAbove?: number;
  /** Where it is drawn, px from the corner of its cell, if that is not on whole cells: as data/map/interiors.json places it. */
  drawn?: Box;
};
export const PANELS = {
  [STAND]: { title: 'The stand', rowsAbove: 2 },
  [BOARD]: { title: 'Notice board', rowsAbove: 1 },
  [FIRE_PIT]: { title: 'Campfire', rowsAbove: 1 },
  [CHEST]: { title: 'The chest', drawn: { x: 1, y: -2, w: 16, h: 16 } },
  [BOOKSHELF]: { title: 'Bookshelf', drawn: { x: -8, y: -12, w: 24, h: 26 } },
  [OVEN]: { title: 'The oven', drawn: { x: -8, y: -18, w: 32, h: 32 } },
  [WINDMILL]: { title: 'The windmill' },
} satisfies Record<string, Panel>;
export type PanelKind = keyof typeof PANELS;

const panelOf = (kind: string): Panel | undefined => (Object.hasOwn(PANELS, kind) ? PANELS[kind as PanelKind] : undefined);
export const rowsAbove = (kind: string) => panelOf(kind)?.rowsAbove ?? 0;

/** The things in an area (a room's id, or undefined for the town) that open a panel. */
export const withPanel = (things: ThingDef[], area: string | undefined) =>
  things.filter((t): t is ThingDef & { kind: PanelKind } => t.area === area && !!panelOf(t.kind));

/** What a thing covers as it is drawn, not only the cells it blocks: px of the map. */
export function boxOf({ kind, cells }: ThingDef, tileDim: number): Box {
  const xs = cells.map(([x]) => x);
  const ys = cells.map(([, y]) => y);
  const [left, top] = [Math.min(...xs), Math.min(...ys)];
  const drawn = panelOf(kind)?.drawn;
  if (drawn) return { ...drawn, x: left * tileDim + drawn.x, y: top * tileDim + drawn.y };
  const above = rowsAbove(kind);
  return { x: left * tileDim, y: (top - above) * tileDim, w: (Math.max(...xs) - left + 1) * tileDim, h: (Math.max(...ys) - top + 1 + above) * tileDim };
}

/** What opens a panel at a point (px of the map). */
export const panelAt = (things: ThingDef[], area: string | undefined, at: Point, tileDim: number): PanelKind | undefined =>
  withPanel(things, area).find((t) => {
    const { x, y, w, h } = boxOf(t, tileDim);
    return at.x >= x && at.x < x + w && at.y >= y && at.y < y + h;
  })?.kind;
