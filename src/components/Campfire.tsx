import * as PIXI from 'pixi.js';
import { useMemo } from 'react';
import { AnimatedSprite, Container, Graphics, Sprite } from '@pixi/react';
import { FIRE_PIT, isLit } from '../../convex/aiTown/fires.ts';
import { ThingDef, ThingState } from '../../convex/aiTown/things.ts';
import { Point } from '../../convex/util/types.ts';
import { useArt } from '../hooks/useArt.ts';
import { isBehind } from './Market.tsx';

// The fire pit (town-8lk.3), called the campfire on the page: lit while there is wood in it, and out. The map has
// nothing on its tile, so all of it is drawn here, by its state: the pack's bonfire, two tiles high, on its tile
// and the one above.

export const FIRE_FRAMES = { frames: 6, w: 16, h: 32 };
// About 8 frames a second.
const SPEED = 8 / 60;

/** One, with the bottom left corner of its tile at 0, 0. */
export function Fire({ lit }: { lit: boolean }) {
  const art = useArt(lit ? 'campfire-lit' : 'campfire');
  const frames = useMemo(() => {
    const { w, h } = FIRE_FRAMES;
    return lit && art ? Array.from({ length: FIRE_FRAMES.frames }, (_, i) => new PIXI.Texture(art.baseTexture, new PIXI.Rectangle(i * w, 0, w, h))) : undefined;
  }, [art, lit]);
  if (art === undefined) return null;
  if (frames) return <AnimatedSprite textures={frames} isPlaying animationSpeed={SPEED} anchor={{ x: 0, y: 1 }} />;
  if (art) return <Sprite texture={art} anchor={{ x: 0, y: 1 }} />;
  return <Graphics draw={lit ? drawLit : drawOut} />;
}

// Without the art pack: two crossed logs in a ring of stones, with a flame on them while it is lit.
function drawOut(g: PIXI.Graphics) {
  g.clear().beginFill(0x6f6f78).drawEllipse(8, -5, 7, 4).endFill();
  g.beginFill(0x2b2024).drawEllipse(8, -5, 5, 2.5).endFill();
  g.lineStyle(2, 0x7a4e2a).moveTo(4, -4).lineTo(12, -8).moveTo(12, -4).lineTo(4, -8).lineStyle(0);
}
function drawLit(g: PIXI.Graphics) {
  drawOut(g);
  g.beginFill(0xffa42e).drawPolygon([3, -6, 2, -11, 5, -10, 8, -20, 11, -10, 14, -11, 13, -6]).endFill();
  g.beginFill(0xfff0a0).drawPolygon([6, -6, 8, -13, 10, -6]).endFill();
}

type Props = { things: ThingDef[]; states: Map<string, ThingState>; area: string | undefined; tileDim: number; players: Array<{ position: Point }> };

/** The campfires in one area. Drawn twice: `under` the players, and `over` them while someone is behind it. */
export function Campfires({ things, states, area, tileDim, players, layer }: Props & { layer: 'under' | 'over' }) {
  return (
    <Container>
      {things
        .filter((t) => t.kind === FIRE_PIT && t.area === area && (layer === 'over') === players.some((p) => isBehind(t, p.position)))
        .map((t) => (
          <Container key={t.id} x={t.cells[0][0] * tileDim} y={(t.cells[0][1] + 1) * tileDim}>
            <Fire lit={isLit(states, t)} />
          </Container>
        ))}
    </Container>
  );
}
