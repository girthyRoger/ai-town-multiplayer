import * as PIXI from 'pixi.js';
import { Container, Graphics, Sprite } from '@pixi/react';
import { useCallback } from 'react';
import { CROPS, CropStage, Plot, growingOver, isBare, stageOf } from '../../convex/aiTown/soil.ts';
import { useArt } from '../hooks/useArt.ts';
import { soilTile } from '../soilTiles.ts';

// Tilled soil (town-ryd.2) and the crops in it (town-ryd.3), in the pack's art (town-ryd.7). The
// Plain ones are drawn on a machine without the art.

const EARTH = 0x6b4428;
const FURROW = 0x54331d;
// Close to returning to grass: paler and greener, with grass coming through.
const OVERGROWN_EARTH = 0x8a7f4b;
const OVERGROWN_FURROW = 0x756f3d;
const SPROUT = 0x5f9a3c;

type Sides = { north: boolean; east: boolean; south: boolean; west: boolean };

// Along an edge with grass beyond it, how far the grass comes in, px, one step per 2 px: uneven, so
// a field does not look ruled. An edge shared with another tilled tile has none, so they join.
const RAGGED = [2, 1, 1, 2, 1, 0, 1, 2];
const STEP = 2;

/** One tile of soil, joined to the tilled tiles on the sides given. */
function PlainSoil({ joined, overgrown, tileDim }: { joined: Sides; overgrown: boolean; tileDim: number }) {
  const { north, east, south, west } = joined;
  const draw = useCallback(
    (g: PIXI.Graphics) => {
      g.clear();
      // Row by row, so each row can start and end where the ragged edge does.
      const rows = tileDim / STEP;
      const inset = (i: number) => RAGGED[i % RAGGED.length];
      for (let row = 0; row < rows; row++) {
        const left = west ? 0 : inset(row);
        const right = tileDim - (east ? 0 : inset(row + 3));
        // The top and bottom rows are cut from above and below instead, column by column.
        const furrow = row % 2 === 1;
        g.beginFill(overgrown ? (furrow ? OVERGROWN_FURROW : OVERGROWN_EARTH) : furrow ? FURROW : EARTH);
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
      if (overgrown) drawSprouts(g);
    },
    [north, east, south, west, overgrown, tileDim],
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

// The pack has no soil going back to grass: its soil, paler and greener, with grass coming through.
const OVERGROWN_TINT = 0xc4d890;

/** One tile of soil; `tilled(dx, dy)` says whether the tile that far from it is tilled too. */
function SoilTile({ tilled, overgrown, tileDim }: { tilled: (dx: number, dy: number) => boolean; overgrown: boolean; tileDim: number }) {
  const { col, row } = soilTile(tilled) ?? { col: 0, row: 3 };
  const picture = useArt('soil', { x: col * tileDim, y: row * tileDim, w: tileDim, h: tileDim });
  const sprouts = useCallback(
    (g: PIXI.Graphics) => {
      g.clear();
      if (overgrown) drawSprouts(g);
    },
    [overgrown],
  );
  if (picture === undefined) return null;
  if (!picture) {
    const joined = { north: tilled(0, -1), east: tilled(1, 0), south: tilled(0, 1), west: tilled(-1, 0) };
    return <PlainSoil joined={joined} overgrown={overgrown} tileDim={tileDim} />;
  }
  return (
    <>
      <Sprite texture={picture} tint={overgrown ? OVERGROWN_TINT : 0xffffff} />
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

// How each stage of wheat is drawn, first to last. A crop with no drawing of its own is drawn as wheat (`drawnAt`).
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

/** Which of `count` pictures, seed to ripe, shows a crop at a stage: where that comes among its own. */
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

// Each crop's picture and how many 16x16 stages it has, seed to ripe: wheat has six, as the game does (town-ryd.7,
// town-3fb.12). A crop with none of its own is drawn as wheat.
const CROP_PICTURES: Record<string, { name: string; stages: number }> = {
  wheat: { name: 'wheat-crop', stages: 6 },
};

/** What stands on a tile: a crop at a stage. */
function CropMarker({ kind, stage, tileDim }: { kind: string; stage: CropStage; tileDim: number }) {
  const crop = CROP_PICTURES[kind] ?? CROP_PICTURES.wheat;
  const picture = useArt(crop.name, { x: drawnAt(kind, stage, crop.stages) * tileDim, y: 0, w: tileDim, h: tileDim });
  if (picture === undefined) return null;
  return picture ? <Sprite texture={picture} /> : <PlainCrop kind={kind} stage={stage} />;
}

/** The town's soil and what grows in it. There is none in a room. */
export function Soil({ soil, tileDim }: { soil: Map<string, Plot>; tileDim: number }) {
  const plots = [...soil.values()];
  const tilled = new Set(plots.map((p) => `${p.x},${p.y}`));
  const has = (x: number, y: number) => tilled.has(`${x},${y}`);
  return (
    <Container>
      {plots.map(({ id, x, y, cell }) => (
        <Container key={id} x={x * tileDim} y={y * tileDim}>
          <SoilTile
            tilled={(dx, dy) => has(x + dx, y + dy)}
            overgrown={growingOver(cell)}
            tileDim={tileDim}
          />
          {/* A page left open from before a crop was added does not know its stages: bare soil. */}
          {!isBare(cell) && cell.crop in CROPS && <CropMarker kind={cell.crop} stage={stageOf(cell)} tileDim={tileDim} />}
        </Container>
      ))}
    </Container>
  );
}
