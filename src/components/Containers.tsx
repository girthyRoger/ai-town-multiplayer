import * as PIXI from 'pixi.js';
import { Container, Graphics } from '@pixi/react';
import { useCallback } from 'react';
import { BARREL, BarrelWord, barrelWord } from '../../convex/aiTown/containers.ts';
import { ThingDef, ThingState } from '../../convex/aiTown/things.ts';

// Barrels (town-ryd.4). The map draws every barrel empty, so only the water is drawn here, over it. The pack's barrel is
// only ever empty, so its water is drawn, in the blues of the pack's own buckets (town-ryd.7).

const SURFACE = 0x8dfdff;
const WATER_BELOW = 0x0092dd;
// The inside of the map's barrel, from the bottom row up, px from its tile's corner. Each level
// fills one row more, and the topmost is the surface (the levels chosen in town-ryd.7).
const INSIDE = [
  { x: 5, y: 2, w: 7 },
  { x: 4, y: 1, w: 9 },
  { x: 4, y: 0, w: 9 },
  { x: 5, y: -1, w: 7 },
];
const ROWS: Record<BarrelWord, number> = { empty: 0, 'some water': 1, 'half full': 2, 'nearly full': 3, full: 4 };

/** The water in a barrel, on the barrel's tile. */
function BarrelWater({ level }: { level: BarrelWord }) {
  const draw = useCallback(
    (g: PIXI.Graphics) => {
      g.clear();
      const rows = ROWS[level];
      INSIDE.slice(0, rows).forEach(({ x, y, w }, i) => {
        g.beginFill(i === rows - 1 ? SURFACE : WATER_BELOW).drawRect(x, y, w, 1).endFill();
      });
    },
    [level],
  );
  return <Graphics draw={draw} />;
}

/** What shows of the barrels in one area: a room's id, or undefined for the town. */
export function Containers({
  things,
  states,
  area,
  tileDim,
}: {
  things: ThingDef[];
  states: Map<string, ThingState>;
  area: string | undefined;
  tileDim: number;
}) {
  return (
    <Container>
      {things
        .filter((t) => t.area === area && t.kind === BARREL)
        .map(({ id, cells: [[x, y]] }) => (
          <Container key={id} x={x * tileDim} y={y * tileDim}>
            <BarrelWater level={barrelWord(states, id)} />
          </Container>
        ))}
    </Container>
  );
}
