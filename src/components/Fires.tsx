import * as PIXI from 'pixi.js';
import { useCallback, useMemo } from 'react';
import { AnimatedSprite, Container, Graphics, Sprite } from '@pixi/react';
import { FIRE_PIT } from '../../convex/aiTown/fires.ts';
import { ThingDef } from '../../convex/aiTown/things.ts';
import { Point } from '../../convex/util/types.ts';
import { cut } from '../cut.ts';
import { useArt } from '../hooks/useArt.ts';
import { FIRE_PICTURES } from '../pictures.ts';
import { isBehind } from './Market.tsx';

// Whatever has a fire (town-8lk.3, town-8lk.6, town-b4k.10, town-beo.7, town-mzt.2): the campfire, the stove, the oven, the
// furnace and the fireplace. The map has nothing where they stand, so all of each is drawn here, burning or out.

// About 8 frames a second.
const SPEED = 8 / 60;

/** One of a kind, with the top left corner of its first cell at 0, 0. */
export function Fire({ kind, lit }: { kind: string; lit: boolean }) {
  const { name, lit: burning, frames: count, x, y, w, h } = FIRE_PICTURES[kind];
  const art = useArt(lit ? burning : name);
  const frames = useMemo(
    () => (lit && art ? Array.from({ length: count }, (_, i) => cut(art.baseTexture, i * w, 0, w, h)) : undefined),
    [art, lit, count, w, h],
  );
  const drawPlain = useCallback(
    (g: PIXI.Graphics) => {
      g.clear();
      (kind === FIRE_PIT ? drawLogs : drawStones)(g);
      if (lit) drawFlame(g);
    },
    [kind, lit],
  );
  if (art === undefined) return null;
  if (frames) return <AnimatedSprite textures={frames} isPlaying animationSpeed={SPEED} x={x} y={y} />;
  return art ? <Sprite texture={art} x={x} y={y} /> : <Graphics draw={drawPlain} />;
}

// Without the art pack: two crossed logs in a ring of stones, or a block of stone with a hole in it, and the same flame in both.
function drawLogs(g: PIXI.Graphics) {
  g.beginFill(0x6f6f78).drawEllipse(8, 11, 7, 4).endFill();
  g.beginFill(0x2b2024).drawEllipse(8, 11, 5, 2.5).endFill();
  g.lineStyle(2, 0x7a4e2a).moveTo(4, 12).lineTo(12, 8).moveTo(12, 12).lineTo(4, 8).lineStyle(0);
}
function drawStones(g: PIXI.Graphics) {
  g.beginFill(0x6f6f78).drawRect(1, -6, 14, 21).endFill();
  g.beginFill(0x2b2024).drawRect(3, 4, 10, 9).endFill();
}
function drawFlame(g: PIXI.Graphics) {
  g.beginFill(0xffa42e).drawPolygon([3, 10, 2, 6, 5, 8, 8, 0, 11, 8, 14, 6, 13, 10]).endFill();
  g.beginFill(0xfff0a0).drawPolygon([6, 10, 8, 3, 10, 10]).endFill();
}

type Props = { things: ThingDef[]; burns: (thing: ThingDef) => boolean; area: string | undefined; tileDim: number; players: Array<{ position: Point }> };

/** Those in one area: a room's id, or undefined for the town. Drawn twice: `under` the players, and `over` them while someone is behind it. */
export function Fires({ things, burns, area, tileDim, players, layer }: Props & { layer: 'under' | 'over' }) {
  return (
    <Container>
      {things
        .filter((t) => Object.hasOwn(FIRE_PICTURES, t.kind) && t.area === area && (layer === 'over') === players.some((p) => isBehind(t, p.position)))
        .map((t) => (
          <Container key={t.id} x={t.cells[0][0] * tileDim} y={t.cells[0][1] * tileDim}>
            <Fire kind={t.kind} lit={burns(t)} />
          </Container>
        ))}
    </Container>
  );
}
