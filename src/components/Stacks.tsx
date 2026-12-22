import * as PIXI from 'pixi.js';
import { Container, Graphics, Text } from '@pixi/react';
import { useCallback } from 'react';
import { Stack } from '../../convex/aiTown/stacks.ts';

// Stacks of things (town-ryd.1). However many there are, a stack is drawn as one item: on the
// ground with its count in the tile's bottom-right corner, above a carrier's head without one
// (town-ryd.7).

// A plain marker, coloured by kind, until town-ryd.7 brings the pack's art; only StackItem changes
// then.
const ITEM = { w: 8, h: 6 };
const COLOURS: Record<string, number> = { wheat: 0xe3b83f, flour: 0xf4eedd, bread: 0x9c6233 };
// A kind this build of the page does not know yet still shows.
const OTHER_COLOUR = 0xb0b0b0;
const OUTLINE = 0x281a1c;

// How much room a carried item takes above the head: what else is drawn there starts above it.
export const CARRIED_HEIGHT = ITEM.h + 2;

/** One item of a kind, with its bottom centre at (x, y). */
export function StackItem({ kind, x, y }: { kind: string; x: number; y: number }) {
  const draw = useCallback(
    (g: PIXI.Graphics) => {
      g.clear();
      g.lineStyle(1, OUTLINE);
      g.beginFill(COLOURS[kind] ?? OTHER_COLOUR);
      g.drawRoundedRect(-ITEM.w / 2, -ITEM.h, ITEM.w, ITEM.h, 2);
      g.endFill();
    },
    [kind],
  );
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
            {/* A little above the middle, so the count leaves most of it in sight. */}
            <StackItem kind={s.kind} x={tileDim / 2} y={tileDim / 2 + 2} />
            <Text x={tileDim} y={tileDim} scale={0.4} resolution={8} text={`${s.count}`} style={COUNT_STYLE} anchor={{ x: 1, y: 1 }} />
          </Container>
        ))}
    </Container>
  );
}
