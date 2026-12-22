import * as PIXI from 'pixi.js';
import { Container, Graphics } from '@pixi/react';
import { useCallback } from 'react';
import { Work } from '../../convex/aiTown/crafting.ts';
import { CROPS, CropStage, Plot, growingOver, stageOf } from '../../convex/aiTown/farming.ts';

// Tilled soil (town-ryd.2), the crops in it (town-ryd.3) and what a character works with, also
// at a windmill (town-ryd.5) or an oven (town-ryd.6).
// Plain markers until town-ryd.7 brings the pack's art; only SoilTile, CropMarker and ToolMarker
// change then.

const EARTH = 0x6b4428;
const FURROW = 0x54331d;
// Close to returning to grass: paler and greener, with grass coming through.
const OVERGROWN_EARTH = 0x8a7f4b;
const OVERGROWN_FURROW = 0x756f3d;
const SPROUT = 0x5f9a3c;
const OUTLINE = 0x281a1c;

type Sides = { north: boolean; east: boolean; south: boolean; west: boolean };

// Along an edge with grass beyond it, how far the grass comes in, px, one step per 2 px: uneven, so
// a field does not look ruled. An edge shared with another tilled tile has none, so they join.
const RAGGED = [2, 1, 1, 2, 1, 0, 1, 2];
const STEP = 2;

/** One tile of soil, joined to the tilled tiles on the sides given. */
function SoilTile({ joined, overgrown, tileDim }: { joined: Sides; overgrown: boolean; tileDim: number }) {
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
      if (overgrown) {
        g.beginFill(SPROUT);
        for (const [sx, sy] of [[3, 4], [10, 3], [6, 8], [12, 9], [3, 12], [9, 13]]) {
          g.drawRect(sx, sy - 2, 1, 2);
          g.drawRect(sx + 1, sy - 1, 1, 1);
        }
        g.endFill();
      }
    },
    [north, east, south, west, overgrown, tileDim],
  );
  return <Graphics draw={draw} />;
}

const SEED = 0xf0d9a0;
const GREEN = 0x7cc242;
const STALK = 0xc9932b;
const EAR = 0xf6cf4a;
// Where the plants of a tile stand: the foot of each, px from its corner; back row first.
const PLANTS = [[3, 8], [8, 8], [13, 8], [5, 15], [10, 15]];

// How each stage of each crop is drawn. A crop with no drawing of its own is drawn as wheat.
const CROP_DRAWINGS: Record<string, Record<CropStage, (g: PIXI.Graphics) => void>> = {
  wheat: {
    sown: (g) => {
      g.beginFill(SEED);
      for (const [x, y] of PLANTS) g.drawRect(x - 1, y - 3, 2, 2);
      g.endFill();
    },
    growing: (g) => {
      g.beginFill(GREEN);
      for (const [x, y] of PLANTS) {
        g.drawRect(x, y - 5, 1, 5);
        g.drawRect(x - 1, y - 4, 1, 2);
        g.drawRect(x + 1, y - 3, 1, 2);
      }
      g.endFill();
    },
    ripe: (g) => {
      for (const [x, y] of PLANTS) {
        g.beginFill(STALK);
        g.drawRect(x, y - 5, 1, 5);
        g.beginFill(EAR);
        g.drawRect(x - 1, y - 8, 3, 4);
        g.endFill();
      }
    },
  },
};

/** What stands on a tile: a crop at a stage. */
function CropMarker({ kind, stage }: { kind: string; stage: CropStage }) {
  const draw = useCallback(
    (g: PIXI.Graphics) => {
      g.clear();
      (CROP_DRAWINGS[kind] ?? CROP_DRAWINGS.wheat)[stage](g);
    },
    [kind, stage],
  );
  return <Graphics draw={draw} />;
}

/** The town's soil and what grows in it. There is none in a room. */
export function Soil({ soil, tileDim }: { soil: Map<string, Plot>; tileDim: number }) {
  const plots = [...soil.values()];
  const tilled = new Set(plots.map((p) => `${p.x},${p.y}`));
  const has = (x: number, y: number) => tilled.has(`${x},${y}`);
  return (
    <Container>
      {plots.map(({ id, x, y, bareFor, crop }) => (
        <Container key={id} x={x * tileDim} y={y * tileDim}>
          <SoilTile
            joined={{ north: has(x, y - 1), east: has(x + 1, y), south: has(x, y + 1), west: has(x - 1, y) }}
            overgrown={!crop && growingOver(bareFor)}
            tileDim={tileDim}
          />
          {/* A page left open from before a crop was added does not know its stages: bare soil. */}
          {crop && crop.kind in CROPS && <CropMarker kind={crop.kind} stage={stageOf(crop)} />}
        </Container>
      ))}
    </Container>
  );
}

const WOOD = 0xa8713a;
const METAL = 0xd5dbe0;
const SACKING = 0xe6d6ae;
const CRUST = 0xc98a45;
const TOOL_DRAWINGS: Record<Work, (g: PIXI.Graphics) => void> = {
  // A hoe: a long handle, its blade at the top pointing away.
  tilling: (g) => {
    g.lineStyle(3, OUTLINE).moveTo(0, 6).lineTo(0, -6).lineTo(5, -4);
    g.lineStyle(1.5, WOOD).moveTo(0, 5.5).lineTo(0, -5);
    g.lineStyle(1.5, METAL).moveTo(0, -5.5).lineTo(4.5, -4);
  },
  // A bag of seed, two falling from it.
  planting: (g) => {
    g.lineStyle(1, OUTLINE).beginFill(WOOD).drawRoundedRect(-2, -4, 6, 6, 2).endFill();
    g.lineStyle(0).beginFill(SEED).drawRect(-1, -4, 4, 1).drawRect(0, 4, 1, 1).drawRect(3, 5, 1, 1).endFill();
  },
  // A sickle: a short handle and a round blade.
  harvesting: (g) => {
    const blade = () => g.moveTo(1, 1).arc(1, -3, 4, Math.PI / 2, -Math.PI * 0.75, true);
    g.lineStyle(3, OUTLINE).moveTo(1, 6).lineTo(1, 1);
    blade();
    g.lineStyle(1.5, WOOD).moveTo(1, 5.5).lineTo(1, 1.5);
    g.lineStyle(1.5, METAL);
    blade();
  },
  // A full sack, tied at the neck.
  milling: (g) => {
    g.lineStyle(1, OUTLINE).beginFill(SACKING);
    g.drawPolygon([-1, -6, 4, -6, 2.5, -3]).drawRoundedRect(-3, -3, 9, 9, 3).endFill();
    g.lineStyle(1, WOOD).moveTo(0, -3).lineTo(3, -3);
  },
  // A baker's peel: a long handle, a loaf on the flat blade at its top.
  baking: (g) => {
    g.lineStyle(3, OUTLINE).moveTo(1, 7).lineTo(1, -4);
    g.lineStyle(1.5, WOOD).moveTo(1, 6.5).lineTo(1, -4);
    g.lineStyle(1, OUTLINE).beginFill(WOOD).drawRoundedRect(-3, -11, 8, 8, 2).endFill();
    g.lineStyle(0).beginFill(CRUST).drawEllipse(1, -7, 3, 2).endFill();
  },
};

/** The tool of a character at work, held at (x, y); `flipped` when held to the left. */
export function ToolMarker({ work, x, y, flipped }: { work: Work; x: number; y: number; flipped: boolean }) {
  const draw = useCallback(
    (g: PIXI.Graphics) => {
      g.clear();
      TOOL_DRAWINGS[work](g);
    },
    [work],
  );
  return <Graphics draw={draw} x={x} y={y} scale={{ x: flipped ? -1 : 1, y: 1 }} />;
}
