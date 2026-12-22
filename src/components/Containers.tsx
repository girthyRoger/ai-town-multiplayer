import * as PIXI from 'pixi.js';
import { Container, Graphics } from '@pixi/react';
import { useCallback } from 'react';
import { BARREL, BarrelWord, OVEN, barrelWord } from '../../convex/aiTown/containers.ts';
import { ThingDef, ThingState } from '../../convex/aiTown/things.ts';

// The bakery's barrels and oven (town-ryd.4, town-ryd.6). The map draws every barrel empty and the
// oven cold, so only the water and the fire are drawn here, over it. Plain markers until town-ryd.7
// brings the pack's art; only BarrelWater and OvenFire change then.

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

const GLOW = 0xff8a1f;
const FLAME = 0xffa42e;
const FLAME_HEART = 0xfff0a0;

/** The fire of an oven someone bakes at, on the oven's tile. */
function OvenFire() {
  const draw = useCallback((g: PIXI.Graphics) => {
    g.clear();
    // Wider than the oven, so it shows around a baker standing in front of the flame.
    g.beginFill(GLOW, 0.18).drawEllipse(8, 2, 17, 17).endFill();
    g.beginFill(GLOW, 0.25).drawEllipse(8, 4, 11, 11).endFill();
    g.beginFill(FLAME).drawPolygon([3, 10, 2, 6, 5, 7, 8, 0, 11, 7, 14, 6, 13, 10]).endFill();
    g.beginFill(FLAME_HEART).drawPolygon([6, 10, 8, 5, 10, 10]).endFill();
  }, []);
  return <Graphics draw={draw} />;
}

/** What shows of the barrels and ovens in one area: a room's id, or undefined for the town. */
export function Containers({
  things,
  states,
  area,
  isBaking,
  tileDim,
}: {
  things: ThingDef[];
  states: Map<string, ThingState>;
  area: string | undefined;
  isBaking: (ovenId: string) => boolean;
  tileDim: number;
}) {
  return (
    <Container>
      {things
        .filter((t) => t.area === area && (t.kind === BARREL || t.kind === OVEN))
        .map(({ id, kind, cells: [[x, y]] }) => (
          <Container key={id} x={x * tileDim} y={y * tileDim}>
            {kind === BARREL && <BarrelWater level={barrelWord(states, id)} />}
            {kind === OVEN && isBaking(id) && <OvenFire />}
          </Container>
        ))}
    </Container>
  );
}
