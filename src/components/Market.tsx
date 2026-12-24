import { Container, Graphics, Sprite } from '@pixi/react';
import { Rectangle } from 'pixi.js';
import { BOARD } from '../../convex/aiTown/board.ts';
import { STAND } from '../../convex/aiTown/buyers.ts';
import { FIRE_PIT } from '../../convex/aiTown/fires.ts';
import { CHEST } from '../../convex/aiTown/stores.ts';
import { ThingDef } from '../../convex/aiTown/things.ts';
import { Point } from '../../convex/util/types.ts';
import { useArt } from '../hooks/useArt.ts';

// The stand, the board and the chest (town-3fb.9). The map has the stand and the board; only their
// bottom row blocks, so the rows above it are drawn again here, over whoever stands behind them. The
// chest is all drawn here, under everyone: its room's image is shared with the other house.

const TOPS: Record<string, string> = { [STAND]: 'stand-top', [BOARD]: 'board-top' };
// How many rows of a thing stand above the one that blocks. The campfire's is drawn in Campfire.tsx.
const ROWS_ABOVE: Record<string, number> = { [STAND]: 2, [BOARD]: 1, [FIRE_PIT]: 1 };

// The chest stands at the foot of a bed, as a footlocker (the user's choice of 24 Dec 2026): px up from its
// own cell, so that it meets the footboard.
const CHEST_UP = 3;

// Without the art pack: a plain brown chest.
const PLAIN = 0x9a5a34;

function Chest() {
  const texture = useArt('chest');
  if (texture === undefined) return null;
  return texture ? <Sprite texture={texture} /> : <Graphics draw={(g) => void g.clear().beginFill(PLAIN).drawRect(1, 3, 14, 12).endFill()} />;
}

function Top({ name }: { name: string }) {
  const texture = useArt(name);
  return texture ? <Sprite texture={texture} /> : null;
}

const hasPanel = (t: ThingDef, area: string | undefined) => (t.kind in ROWS_ABOVE || t.kind === CHEST) && t.area === area;

/** What a thing covers as it is drawn, the rows above its base included: px of the map. */
function boxOf({ kind, cells }: ThingDef, tileDim: number) {
  const xs = cells.map(([x]) => x);
  const ys = cells.map(([, y]) => y);
  const top = Math.min(...ys) - (ROWS_ABOVE[kind] ?? 0);
  return new Rectangle(Math.min(...xs) * tileDim, top * tileDim, (Math.max(...xs) - Math.min(...xs) + 1) * tileDim, (Math.max(...ys) - top + 1) * tileDim);
}

/** The stand, board, chest or campfire at a point (px of the map): all of it as drawn, not only the cells it blocks. */
export const marketThingAt = (things: ThingDef[], area: string | undefined, { x, y }: Point, tileDim: number) =>
  things.find((t) => hasPanel(t, area) && boxOf(t, tileDim).contains(x, y));

/** A hand over what a click opens. Under the players, who are clicked first; the click itself is PixiGame's. */
export function MarketHands({ things, area, tileDim }: Props) {
  return (
    <Container>
      {things
        .filter((t) => hasPanel(t, area))
        .map((t) => (
          <Container key={t.id} interactive={true} cursor="pointer" hitArea={boxOf(t, tileDim)} />
        ))}
    </Container>
  );
}

type Props = { things: ThingDef[]; area: string | undefined; tileDim: number };

/** The chests in one area: a room's id, or undefined for the town. */
export function Chests({ things, area, tileDim }: Props) {
  return (
    <Container>
      {things
        .filter((t) => t.kind === CHEST && t.area === area)
        .map(({ id, cells: [[x, y]] }) => (
          <Container key={id} x={x * tileDim} y={y * tileDim - CHEST_UP}>
            <Chest />
          </Container>
        ))}
    </Container>
  );
}

// Whether someone is behind a thing, or within a step of it: only then is its top drawn over them, so that
// it never covers what is shown above someone in front of it (their hunger, what they say).
export const isBehind = ({ kind, cells }: ThingDef, { x, y }: Point) => {
  const [[x0, base]] = cells;
  const [x1] = cells[cells.length - 1];
  return x > x0 - 1 && x < x1 + 1 && y < base && y > base - ROWS_ABOVE[kind] - 1;
};

/** What of the stand and the board is over whoever stands behind them. */
export function MarketTops({ things, area, tileDim, players }: Props & { players: Array<{ position: Point }> }) {
  return (
    <Container>
      {things
        .filter((t) => t.kind in TOPS && t.area === area && players.some((p) => isBehind(t, p.position)))
        .map(({ id, kind, cells: [[x, y]] }) => (
          <Container key={id} x={x * tileDim} y={(y - ROWS_ABOVE[kind]) * tileDim}>
            <Top name={TOPS[kind]} />
          </Container>
        ))}
    </Container>
  );
}
