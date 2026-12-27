import * as PIXI from 'pixi.js';
import { Container, Graphics } from '@pixi/react';
import { ThingDef } from '../../convex/aiTown/things.ts';

// The light a fire gives while it is lit (town-8lk.6, town-8lk.14): the same small glow round every kind of thing
// with a fire (Fires.tsx).

const GLOW = 0xff8a1f;

// In the middle of the fire's own cells, and wider than what burns there, so that it shows around someone standing in front of it.
function drawGlow(g: PIXI.Graphics) {
  g.clear();
  g.beginFill(GLOW, 0.18).drawEllipse(8, 2, 17, 17).endFill();
  g.beginFill(GLOW, 0.25).drawEllipse(8, 4, 11, 11).endFill();
}

type Props = { things: ThingDef[]; burns: (thing: ThingDef) => boolean; area: string | undefined; tileDim: number };

/** The light of the fires that are lit in one area: a room's id, or undefined for the town. It takes no taps, as the sky. */
export function Firelight({ things, burns, area, tileDim }: Props) {
  return (
    <Container eventMode="none">
      {things
        .filter((t) => t.area === area && burns(t))
        .map(({ id, cells: [[x, y], ...more] }) => (
          <Graphics key={id} x={(x + more.length / 2) * tileDim} y={y * tileDim} draw={drawGlow} />
        ))}
    </Container>
  );
}
