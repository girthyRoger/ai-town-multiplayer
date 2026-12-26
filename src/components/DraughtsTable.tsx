import { Container, Graphics, Sprite } from '@pixi/react';
import { Rectangle } from 'pixi.js';
import { DRAUGHTS_TABLE } from '../../convex/aiTown/seating.ts';
import { ThingDef } from '../../convex/aiTown/things.ts';
import { Point } from '../../convex/util/types.ts';
import { useArt } from '../hooks/useArt.ts';

// The draughts table (town-7lw.1): a chair on either side of a small table with the board on it. The
// room's own image has none of it, as the other house has the same room; so it is drawn here, in two
// halves: the chairs under whoever sits on them, the table over their knees. Nobody can stand on the
// near side of the table (it is against the front wall), so over every player is always right.

// The pieces, px from the left edge of the first chair's cell and the bottom edge of the row: the
// user's choice of 22 Dec 2026.
const CHAIRS = [
  { name: 'chair-left', x: 2, y: -19 },
  { name: 'chair-right', x: 36, y: -19 },
];
const TABLE = [
  { name: 'draughts-table', x: 13, y: -22, plain: { w: 22, h: 22 } },
  { name: 'draughts-board', x: 16, y: -22 },
];

// Without the art pack: a plain brown table.
const PLAIN = 0x9a5a34;

function Piece({ name, x, y, plain }: { name: string; x: number; y: number; plain?: { w: number; h: number } }) {
  const texture = useArt(name);
  if (texture === null && plain) {
    return <Graphics draw={(g) => void g.clear().beginFill(PLAIN).drawRect(x, y, plain.w, plain.h).endFill()} />;
  }
  return texture ? <Sprite texture={texture} x={x} y={y} /> : null;
}

/** The table as it is drawn, chairs left out: px of the map. */
function boxOf({ cells: [[x, y]] }: ThingDef, tileDim: number) {
  const { x: left, y: top, plain } = TABLE[0];
  return new Rectangle(x * tileDim + left, (y + 1) * tileDim + top, plain!.w, plain!.h);
}

/** The table at a point (px of the map). */
export const draughtsTableAt = (things: ThingDef[], area: string | undefined, { x, y }: Point, tileDim: number) =>
  things.find((t) => t.kind === DRAUGHTS_TABLE && t.area === area && boxOf(t, tileDim).contains(x, y));

/** A hand over each table. Over the players, whose knees are under it; the click itself is PixiGame's. */
export function DraughtsHands({ things, area, tileDim }: { things: ThingDef[]; area: string | undefined; tileDim: number }) {
  return (
    <Container>
      {things
        .filter((t) => t.kind === DRAUGHTS_TABLE && t.area === area)
        .map((t) => (
          <Container key={t.id} interactive={true} cursor="pointer" hitArea={boxOf(t, tileDim)} />
        ))}
    </Container>
  );
}

/** The chairs, or the tables, in one area: a room's id, or undefined for the town. */
export function DraughtsTables({ part, things, area, tileDim }: { part: 'chairs' | 'tables'; things: ThingDef[]; area: string | undefined; tileDim: number }) {
  return (
    <Container>
      {things
        .filter((t) => t.kind === DRAUGHTS_TABLE && t.area === area)
        .map(({ id, cells: [[x, y]] }) => (
          <Container key={id} x={x * tileDim} y={(y + 1) * tileDim}>
            {(part === 'chairs' ? CHAIRS : TABLE).map((piece) => (
              <Piece key={piece.name} {...piece} />
            ))}
          </Container>
        ))}
    </Container>
  );
}
