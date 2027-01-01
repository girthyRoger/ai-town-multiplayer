import * as PIXI from 'pixi.js';
import { Container, Graphics, Sprite, Text } from '@pixi/react';
import { useCallback } from 'react';
import { isFurniture } from '../../convex/aiTown/furniture.ts';
import { COOKED_FISH, GUTTED_FISH, RAW_FISH, Stack, WATER, WOOD, freshness } from '../../convex/aiTown/stacks.ts';
import { useArt } from '../hooks/useArt.ts';
import { goodsPicture, goodsSize } from '../pictures.ts';

// Stacks of things (town-ryd.1). However many there are, a stack is drawn as one item: on the
// ground with its count in the tile's bottom-right corner (but for furniture, of which there is one), above a carrier's head without one
// (town-ryd.7). Water is only ever carried, one item for each bucket (town-ryd.4).

// Without the art, or for a kind this page has no picture of: a plain marker, coloured by kind.
const ITEM = { w: 8, h: 6 };
const COLOURS: Record<string, number> = {
  wheat: 0xe3b83f,
  flour: 0xf4eedd,
  bread: 0x9c6233,
  [RAW_FISH]: 0xe49696,
  [GUTTED_FISH]: 0x7fb2c9,
  [COOKED_FISH]: 0xc9803a,
  [WOOD]: 0x7a4e2a,
  potato: 0xb98a4e,
  pumpkin: 0xe07b1f,
  berries: 0xba1436,
  'baked potato': 0x8a4f33,
  'pumpkin soup': 0xffa214,
  'fish stew': 0x4b7f3a,
  'fish tacos': 0xe69c5a,
  'blueberry muffin': 0x8a3fa0,
  'pumpkin pie': 0xd9601f,
  beans: 0xa63c3c,
  cabbage: 0x9cc65a,
  salt: 0xf2f2f2,
  'bean hotpot': 0xb4502a,
  'salted fish': 0xb9b39a,
  'pickled cabbage': 0xb9c24a,
  'potted plant': 0x4b7f3a,
  candlestick: 0xe3b83f,
  'copper hen': 0xe0682b,
  ...Object.fromEntries(['bed', 'chest', 'table', 'chair', 'cushioned chair'].map((kind) => [kind, 0xa8713a])),
  ...Object.fromEntries(['iron bed', 'iron chest', 'iron lantern'].map((kind) => [kind, 0x898d97])),
};
// Food or raw fish that will soon spoil (town-ryd.6): grey-green, as chosen in town-ryd.7.
const STALE_COLOUR = 0x7f8a6a;
// A kind this build of the page does not know yet still shows.
const OTHER_COLOUR = 0xb0b0b0;
const BUCKET_WOOD = 0xa8713a;
const BUCKET_WATER = 0x3fa9f5;
const OUTLINE = 0x281a1c;

// How far an item held above the head stands over the top of the head: what else is drawn there
// starts above it.
export const carriedHeight = (kind: string) => (isFurniture(kind) ? goodsSize(kind).h : 9);

function drawBucket(g: PIXI.Graphics) {
  g.lineStyle(1, OUTLINE).arc(0, -5.5, 3, Math.PI, 0);
  g.beginFill(BUCKET_WOOD).drawPolygon([-3, -5.5, 3, -5.5, 2, -0.5, -2, -0.5]).endFill();
  g.lineStyle(0).beginFill(BUCKET_WATER).drawRect(-2.5, -5, 5, 2).endFill();
}

/** One item of what is stacked or carried, with its bottom centre at (x, y). */
export function StackItem({ item, x, y }: { item: { kind: string; age?: number }; x: number; y: number }) {
  const { kind } = item;
  const stale = freshness(item) === 'stale';
  const picture = useArt(goodsPicture(kind, stale));
  const draw = useCallback(
    (g: PIXI.Graphics) => {
      g.clear();
      if (kind === WATER) return drawBucket(g);
      g.lineStyle(1, OUTLINE);
      g.beginFill(stale ? STALE_COLOUR : COLOURS[kind] ?? OTHER_COLOUR);
      g.drawRoundedRect(-ITEM.w / 2, -ITEM.h, ITEM.w, ITEM.h, 2);
      g.endFill();
    },
    [kind, stale],
  );
  if (picture === undefined) return null;
  if (picture) return <Sprite texture={picture} x={x} y={y} anchor={{ x: 0.5, y: 1 }} />;
  return <Graphics draw={draw} x={x} y={y} />;
}

// The pack has no number font. Rendered at a high resolution so it stays sharp when zoomed in.
const COUNT_STYLE = new PIXI.TextStyle({
  fontFamily: 'VCR OSD Mono, monospace',
  fontSize: 16,
  fontWeight: 'bold',
  fill: 0xffffff,
  stroke: OUTLINE,
  strokeThickness: 4,
});

/** The stacks lying in one area: a room's id, or undefined for the town. */
export function Stacks({ stacks, area, tileDim }: { stacks: Map<string, Stack>; area: string | undefined; tileDim: number }) {
  return (
    <Container>
      {[...stacks.values()]
        .filter((s) => s.area === area)
        .map((s) => (
          <Container key={s.id} x={s.x * tileDim} y={s.y * tileDim}>
            <StackItem item={s} x={tileDim / 2} y={tileDim} />
            {!isFurniture(s.kind) && <Text x={tileDim} y={tileDim} scale={0.4} resolution={8} text={`${s.count}`} style={COUNT_STYLE} anchor={{ x: 1, y: 1 }} />}
          </Container>
        ))}
    </Container>
  );
}
