import { Container, Sprite } from '@pixi/react';
import { Rectangle } from 'pixi.js';
import { BOARD } from '../../convex/aiTown/board.ts';
import { STAND } from '../../convex/aiTown/buyers.ts';
import { ThingDef, ThingState } from '../../convex/aiTown/things.ts';
import { Point } from '../../convex/util/types.ts';
import { useArt } from '../hooks/useArt.ts';
import { boxOf, rowsAbove, stairsIn, withPanel } from '../panels.ts';

// The stand and the board (town-3fb.9), and the hands over all that opens a panel (panels.ts). Only the bottom row of the
// stand and of the board blocks, so the rows above it are drawn again here, over whoever stands behind them.

const TOPS: Record<string, string> = { [STAND]: 'stand-top', [BOARD]: 'board-top' };

function Top({ name }: { name: string }) {
  const texture = useArt(name);
  return texture ? <Sprite texture={texture} /> : null;
}

/** A hand over what a click opens. Under the players, who are clicked first; the click itself is PixiGame's. */
export function MarketHands({ things, states, area, tileDim }: Props & { states: ReadonlyMap<string, ThingState> }) {
  return (
    <Container>
      {[...withPanel(things, states, area), ...stairsIn(things, area)].map((t) => {
        const { x, y, w, h } = boxOf(t, tileDim);
        return <Container key={t.id} interactive={true} cursor="pointer" hitArea={new Rectangle(x, y, w, h)} />;
      })}
    </Container>
  );
}

type Props = { things: ThingDef[]; area: string | undefined; tileDim: number };

// Whether someone is behind a thing, or within a step of it: only then is its top drawn over them, so that
// it never covers what is shown above someone in front of it (their hunger, what they say).
export const isBehind = ({ kind, cells }: ThingDef, { x, y }: Point) => {
  const [[x0, base]] = cells;
  const [x1] = cells[cells.length - 1];
  return x > x0 - 1 && x < x1 + 1 && y < base && y > base - rowsAbove(kind) - 1;
};

/** What of the stand and the board is over whoever stands behind them. */
export function MarketTops({ things, area, tileDim, players }: Props & { players: Array<{ position: Point }> }) {
  return (
    <Container>
      {things
        .filter((t) => t.kind in TOPS && t.area === area && players.some((p) => isBehind(t, p.position)))
        .map(({ id, kind, cells: [[x, y]] }) => (
          <Container key={id} x={x * tileDim} y={(y - rowsAbove(kind)) * tileDim}>
            <Top name={TOPS[kind]} />
          </Container>
        ))}
    </Container>
  );
}
