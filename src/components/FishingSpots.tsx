import * as PIXI from 'pixi.js';
import { useMemo } from 'react';
import { AnimatedSprite, Container, Graphics } from '@pixi/react';
import { FISHING_SPOT } from '../../convex/aiTown/reach.ts';
import { waterInReach } from '../../convex/aiTown/water.ts';
import { WorldMap } from '../../convex/aiTown/worldMap.ts';
import { useArt } from '../hooks/useArt.ts';

// The fishing spots (town-8lk.1): on the water off each of a spot's cells, a small ripple going round (the
// pack's `fishing-spot`), just where the bobber of someone fishing there lands. The ground they stand on shows
// nothing.

// The ripple's frames, and about 9 of them a second.
const RIPPLE = { frames: 11, size: 16, speed: 9 / 60 };
// The middle of the ring it goes round in, in its frame.
const RING = { x: 8.5 / RIPPLE.size, y: 0.5 };
// Where the bobber is in the pack's fishing frames, from the middle of the fisher's cell, by where the water is.
const BOBBER = { right: { x: 18, y: 10 }, left: { x: -18, y: 10 }, down: { x: 0, y: 24 }, up: { x: 0, y: -23 } };

function Ripple({ x, y }: { x: number; y: number }) {
  const art = useArt('fishing-spot');
  const frames = useMemo(
    () =>
      art &&
      Array.from({ length: RIPPLE.frames }, (_, i) => new PIXI.Texture(art.baseTexture, new PIXI.Rectangle(i * RIPPLE.size, 0, RIPPLE.size, RIPPLE.size))),
    [art],
  );
  if (frames === undefined) return null;
  if (frames) return <AnimatedSprite textures={frames} isPlaying animationSpeed={RIPPLE.speed} anchor={RING} x={x} y={y} />;
  // Without the art pack: a plain ring, in the ripple's blue.
  return <Graphics x={x} y={y} draw={(g) => void g.clear().lineStyle(2, 0x005ba7).drawCircle(0, 0, 5)} />;
}

/** The fishing spots in one area: a room's id, or undefined for the town. */
export function FishingSpots({ map, area }: { map: WorldMap; area: string | undefined }) {
  const { things, tileDim } = map;
  return (
    <Container>
      {things
        .filter((t) => t.kind === FISHING_SPOT && t.area === area)
        .flatMap(({ id, cells }) =>
          cells.map(([x, y]) => {
            // The water a fisher there is turned to (fishingCommands.ts).
            const water = waterInReach(map, { position: { x, y } });
            if (!water) return null;
            const at = BOBBER[water.x > x ? 'right' : water.x < x ? 'left' : water.y > y ? 'down' : 'up'];
            return <Ripple key={`${id}:${x},${y}`} x={(x + 0.5) * tileDim + at.x} y={(y + 0.5) * tileDim + at.y} />;
          }),
        )}
    </Container>
  );
}
