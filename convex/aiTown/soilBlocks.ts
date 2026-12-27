// The town's soil as it is saved (town-8lk.18): the cells of each square of 8 by 8 are one row of the table `soilBlocks`.
// Players till without limit, so it is not in the world document, which is rewritten every second and has a size it
// can't pass; and a field is a few rows to read, not one a cell. A row says how its cells stood as of a moment of the
// town's clock (asOf.ts).

import { Infer, v } from 'convex/values';
import { Plot, plotValidator } from './soil';

const SIDE = 8;

export const soilBlockFields = {
  // Which square, counted from the top left: "4,2" is x 32 to 39 and y 16 to 23.
  block: v.string(),
  // Its tilled cells, row by row. There is no row for a square with none.
  plots: v.array(plotValidator),
  // The town's clock when they were so.
  asOf: v.number(),
};
const soilBlockValidator = v.object(soilBlockFields);
export type SoilBlock = Infer<typeof soilBlockValidator>;

const blockOf = ({ x, y }: Plot) => `${Math.floor(x / SIDE)},${Math.floor(y / SIDE)}`;

/** The rows of some soil, as it is now. The cells of each are in one order, whichever was tilled first. */
export function blocksOf(soil: Iterable<Plot>, asOf: number): SoilBlock[] {
  const blocks = new Map<string, SoilBlock>();
  for (const plot of soil) {
    const block = blockOf(plot);
    const row = blocks.get(block) ?? { block, plots: [], asOf };
    blocks.set(block, row);
    row.plots.push({ ...plot });
  }
  for (const { plots } of blocks.values()) plots.sort((a, b) => a.y - b.y || a.x - b.x);
  return [...blocks.values()];
}
