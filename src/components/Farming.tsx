import * as PIXI from 'pixi.js';
import { Container, Graphics, Sprite } from '@pixi/react';
import { useCallback, useMemo } from 'react';
import { CROPS, CropStage, Plot, growingOver, isBare, stageOf } from '../../convex/aiTown/soil.ts';
import { CROP_PICTURES } from '../pictures.ts';
import { useArt } from '../hooks/useArt.ts';
import { soilTile } from '../soilTiles.ts';
import { winterPicture } from '../winterLook.ts';

// Tilled soil (town-ryd.2) and the crops in it (town-ryd.3), in the pack's art (town-ryd.7). The
// Plain ones are drawn on a machine without the art.

// How soil looks: its plain colours, and what the pack's is tinted with, as the pack has neither of the last two in brown.
// `overgrown`: close to returning to grass, so paler and greener, with grass coming through. `watered`: dark, under a
// crop that grows. One that waits for water stands in dry soil (town-8lk.17). `frozen`: all of it, in a hard winter.
const LOOKS = {
  dry: { earth: 0x6b4428, furrow: 0x54331d, tint: 0xffffff },
  overgrown: { earth: 0x8a7f4b, furrow: 0x756f3d, tint: 0xc4d890 },
  watered: { earth: 0x452a1f, furrow: 0x352018, tint: 0xaa96af },
  frozen: { earth: 0x4a5296, furrow: 0x3c4380, tint: 0xffffff },
};
type Look = keyof typeof LOOKS;
const SPROUT = 0x5f9a3c;

type Sides = { north: boolean; east: boolean; south: boolean; west: boolean };

// Along an edge with grass beyond it, how far the grass comes in, px, one step per 2 px: uneven, so
// a field does not look ruled. An edge shared with another tilled tile has none, so they join.
const RAGGED = [2, 1, 1, 2, 1, 0, 1, 2];
const STEP = 2;

/** One tile of soil, joined to the tilled tiles on the sides given. */
function PlainSoil({ joined, look, tileDim }: { joined: Sides; look: Look; tileDim: number }) {
  const { north, east, south, west } = joined;
  const draw = useCallback(
    (g: PIXI.Graphics) => {
      g.clear();
      const { earth, furrow } = LOOKS[look];
      // Row by row, so each row can start and end where the ragged edge does.
      const rows = tileDim / STEP;
      const inset = (i: number) => RAGGED[i % RAGGED.length];
      for (let row = 0; row < rows; row++) {
        const left = west ? 0 : inset(row);
        const right = tileDim - (east ? 0 : inset(row + 3));
        // The top and bottom rows are cut from above and below instead, column by column.
        g.beginFill(row % 2 === 1 ? furrow : earth);
        if ((row === 0 && !north) || (row === rows - 1 && !south)) {
          for (let px = left; px < right; px++) {
            const cut = inset(Math.floor(px / STEP) + (row === 0 ? 1 : 5));
            if (cut < STEP) g.drawRect(px, row * STEP + (row === 0 ? cut : 0), 1, STEP - cut);
          }
        } else {
          g.drawRect(left, row * STEP, right - left, STEP);
        }
        g.endFill();
      }
      if (look === 'overgrown') drawSprouts(g);
    },
    [north, east, south, west, look, tileDim],
  );
  return <Graphics draw={draw} />;
}

function drawSprouts(g: PIXI.Graphics) {
  g.beginFill(SPROUT);
  for (const [sx, sy] of [[3, 4], [10, 3], [6, 8], [12, 9], [3, 12], [9, 13]]) {
    g.drawRect(sx, sy - 2, 1, 2);
    g.drawRect(sx + 1, sy - 1, 1, 1);
  }
  g.endFill();
}

/** One tile of soil; `joins(dx, dy)` says whether the tile that far from it looks the same, or is under it all. */
function SoilTile({ joins, look, tileDim }: { joins: (dx: number, dy: number) => boolean; look: Look; tileDim: number }) {
  const { col, row } = soilTile(joins) ?? { col: 0, row: 3 };
  const picture = useArt(winterPicture('soil', look === 'frozen'), { x: col * tileDim, y: row * tileDim, w: tileDim, h: tileDim });
  const sprouts = useCallback(
    (g: PIXI.Graphics) => {
      g.clear();
      if (look === 'overgrown') drawSprouts(g);
    },
    [look],
  );
  if (picture === undefined) return null;
  if (!picture) {
    const joined = { north: joins(0, -1), east: joins(1, 0), south: joins(0, 1), west: joins(-1, 0) };
    return <PlainSoil joined={joined} look={look} tileDim={tileDim} />;
  }
  return (
    <>
      <Sprite texture={picture} tint={LOOKS[look].tint} />
      <Graphics draw={sprouts} />
    </>
  );
}

const SEED = 0xf0d9a0;
const GREEN = 0x7cc242;
const STALK = 0xc9932b;
const EAR = 0xf6cf4a;
// Where the plants of a tile stand: the foot of each, px from its corner; back row first.
const PLANTS = [[3, 8], [8, 8], [13, 8], [5, 15], [10, 15]];

// Without the art, or for a crop with no picture: how each stage of wheat is drawn, first to last. A crop with no
// drawing of its own is drawn as wheat (`drawnAt`).
const CROP_DRAWINGS: Record<string, Array<(g: PIXI.Graphics) => void>> = {
  wheat: [
    // sown
    (g) => {
      g.beginFill(SEED);
      for (const [x, y] of PLANTS) g.drawRect(x - 1, y - 3, 2, 2);
      g.endFill();
    },
    // sprouting
    (g) => {
      g.beginFill(GREEN);
      for (const [x, y] of PLANTS) g.drawRect(x, y - 3, 1, 3);
      g.endFill();
    },
    // growing
    (g) => {
      g.beginFill(GREEN);
      for (const [x, y] of PLANTS) {
        g.drawRect(x, y - 5, 1, 5);
        g.drawRect(x - 1, y - 4, 1, 2);
        g.drawRect(x + 1, y - 3, 1, 2);
      }
      g.endFill();
    },
    // tall and green
    (g) => {
      g.beginFill(GREEN);
      for (const [x, y] of PLANTS) {
        g.drawRect(x, y - 8, 1, 8);
        g.drawRect(x - 1, y - 7, 1, 3);
        g.drawRect(x + 1, y - 5, 1, 3);
      }
      g.endFill();
    },
    // turning gold
    (g) => {
      for (const [x, y] of PLANTS) {
        g.beginFill(GREEN);
        g.drawRect(x, y - 5, 1, 5);
        g.beginFill(EAR);
        g.drawRect(x, y - 8, 1, 3);
        g.endFill();
      }
    },
    // ripe
    (g) => {
      for (const [x, y] of PLANTS) {
        g.beginFill(STALK);
        g.drawRect(x, y - 5, 1, 5);
        g.beginFill(EAR);
        g.drawRect(x - 1, y - 8, 3, 4);
        g.endFill();
      }
    },
  ],
};

/** Which of `count` drawings, seed to ripe, shows a crop at a stage: where that comes among its own. */
function drawnAt(kind: string, stage: CropStage, count: number) {
  const { stages } = CROPS[kind];
  return Math.round((stages.findIndex((s) => s.word === stage) / (stages.length - 1)) * (count - 1));
}

function PlainCrop({ kind, stage }: { kind: string; stage: CropStage }) {
  const draw = useCallback(
    (g: PIXI.Graphics) => {
      g.clear();
      const drawings = CROP_DRAWINGS[kind] ?? CROP_DRAWINGS.wheat;
      drawings[drawnAt(kind, stage, drawings.length)](g);
    },
    [kind, stage],
  );
  return <Graphics draw={draw} />;
}

// The pack draws a crop with its foot on the bottom edge of its 16x16 picture, so drawn as it is a seed lies on the line
// between two tiles. Lifted by this share of a tile, a seed lies in the middle; only the ripe pumpkin, the tallest, reaches a pixel into the tile above.
const CROP_LIFT = 3 / 16;

/** What stands on a tile: a crop at a stage. */
function CropMarker({ kind, stage, tileDim }: { kind: string; stage: CropStage; tileDim: number }) {
  const shown = CROP_PICTURES[kind];
  const picture = useArt(shown?.name ?? 'none', { x: (shown?.shows[stage] ?? 0) * tileDim, y: 0, w: tileDim, h: tileDim });
  if (picture === undefined) return null;
  return picture ? <Sprite texture={picture} y={-Math.round(CROP_LIFT * tileDim)} /> : <PlainCrop kind={kind} stage={stage} />;
}

/** The town's soil and what grows in it, with a hand over it, as a click opens its field. There is none in a room. */
export function Soil({ soil, tileDim, winter }: { soil: Map<string, Plot>; tileDim: number; winter: boolean }) {
  const plots = [...soil.values()];
  const cells = (of: Plot[]) => {
    const at = new Set(of.map((p) => `${p.x},${p.y}`));
    return (x: number, y: number) => at.has(`${x},${y}`);
  };
  const tilled = cells(plots);
  const watered = cells(plots.filter(({ cell }) => cell.is === 'growing'));
  const hand = useMemo(() => new PIXI.Rectangle(0, 0, tileDim, tileDim), [tileDim]);
  return (
    <Container>
      {plots.map(({ id, x, y, cell }) => (
        <Container key={id} x={x * tileDim} y={y * tileDim} interactive={true} cursor="pointer" hitArea={hand}>
          <SoilTile joins={(dx, dy) => tilled(x + dx, y + dy)} look={winter ? 'frozen' : growingOver(cell) ? 'overgrown' : 'dry'} tileDim={tileDim} />
          {!winter && watered(x, y) && <SoilTile joins={(dx, dy) => watered(x + dx, y + dy)} look="watered" tileDim={tileDim} />}
          {/* A page left open from before a crop was added does not know its stages: bare soil. */}
          {!isBare(cell) && cell.crop in CROPS && <CropMarker kind={cell.crop} stage={stageOf(cell)} tileDim={tileDim} />}
        </Container>
      ))}
    </Container>
  );
}
