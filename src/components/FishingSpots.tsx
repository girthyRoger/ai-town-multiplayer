import { Container, Graphics, Sprite } from '@pixi/react';
import { FISHING_SPOT } from '../../convex/aiTown/reach.ts';
import { ThingDef } from '../../convex/aiTown/things.ts';
import { useArt } from '../hooks/useArt.ts';

// The fishing spots (town-8lk.1): ground at the water's edge that one stands on to fish, so all of it is drawn
// under everyone. The picture `fishing-spot` is one tile, drawn on each of a spot's cells.

// Without the art pack: a plain landing of planks.
const PLANK = 0x9a6b3f;
const GAP = 0x6d4526;

function Tile({ tileDim }: { tileDim: number }) {
  const texture = useArt('fishing-spot');
  if (texture === undefined) return null;
  if (texture) return <Sprite texture={texture} />;
  return (
    <Graphics
      draw={(g) => {
        g.clear().beginFill(GAP).drawRect(0, 0, tileDim, tileDim).endFill().beginFill(PLANK);
        const planks = 4;
        for (let i = 0; i < planks; i++) g.drawRect(0, (i * tileDim) / planks, tileDim, tileDim / planks - 1);
        g.endFill();
      }}
    />
  );
}

/** The fishing spots in one area: a room's id, or undefined for the town. */
export function FishingSpots({ things, area, tileDim }: { things: ThingDef[]; area: string | undefined; tileDim: number }) {
  return (
    <Container>
      {things
        .filter((t) => t.kind === FISHING_SPOT && t.area === area)
        .flatMap(({ id, cells }) =>
          cells.map(([x, y]) => (
            <Container key={`${id}:${x},${y}`} x={x * tileDim} y={y * tileDim}>
              <Tile tileDim={tileDim} />
            </Container>
          )),
        )}
    </Container>
  );
}
