import * as PIXI from 'pixi.js';
import { AnimatedSprite, Container, Graphics, Sprite } from '@pixi/react';
import { ReactNode, useCallback, useEffect, useMemo, useState } from 'react';
import { BUILDS, LEAN_TO, STRAW_BED, closedBy } from '../../convex/aiTown/builds.ts';
import type { Cells } from '../../convex/aiTown/cells.ts';
import { FITTINGS } from '../../convex/aiTown/fittings.ts';
import { TABLE } from '../../convex/aiTown/furniture.ts';
import type { Placed as PlacedThing } from '../../convex/aiTown/placed.ts';
import { strawOf } from '../../convex/aiTown/shelter.ts';
import type { ThingState } from '../../convex/aiTown/things.ts';
import { PUBLIC_HOUSE_ID, isRunDown } from '../../convex/aiTown/publicHouse.ts';
import type { WorldMap } from '../../convex/aiTown/worldMap.ts';
import { buildingStage, facingOf, isBuilding } from '../buildings.ts';
import { cut } from '../cut.ts';
import { useArt } from '../hooks/useArt.ts';
import { BuildingStage, Drawn, FIRE_PICTURES, LIGHTS, STRAW_IN_LEAN_TO, THING_PICTURES, buildingPicture, thingPicture } from '../pictures.ts';
import { Fire } from './Fires.tsx';
import { winterPicture } from '../winterLook.ts';
import { MAP_SHEETS, SPRITE_SPEED } from './PixiStaticMap.tsx';
import { loadSpritesheet } from './spritesheets.ts';

// What stands in the town and its rooms, and is not drawn with the map, as the map is drawn once: what players put up and what is
// fitted into it (epics town-p59 to town-mzt), the sites of those, and of the map's own the public building and the rocks,
// whose looks change. Each is a picture here, over the ground and under the trees and everyone in the town. Nobody stands on
// the cells of a building, and everyone on a site is in front of it, so nothing has to be drawn over them. What has a fire is
// in Fires.tsx, the roof of a lean-to, which someone sleeps under, in LeanTos.tsx, and a table, which covers the knees of whoever sits
// at it, in Tables.tsx.

/** Something small that is being built is drawn as it will be, half there. */
const UNFINISHED = 0.5;

// The sails of a mill, which turn over its body: this far down from its top left corner.
const MILL = 'mill';
const SAILS_DOWN = 6;

function Sails() {
  const [frames, setFrames] = useState<PIXI.Texture[]>();
  useEffect(() => {
    let live = true;
    const { url, spritesheet } = MAP_SHEETS['tiny-windmill.json'];
    void loadSpritesheet(url, spritesheet).then((sheet) => live && setFrames(sheet.animations.sails));
    return () => {
      live = false;
    };
  }, []);
  return frames ? <AnimatedSprite textures={frames} isPlaying animationSpeed={SPRITE_SPEED} y={SAILS_DOWN} /> : null;
}

// Without the art pack: the cells it closes, the more solid the further it is built.
const PLAIN: Record<BuildingStage, { colour: number; alpha: number }> = {
  marked: { colour: 0x9a5a34, alpha: 0.2 },
  frame: { colour: 0x9a5a34, alpha: 0.45 },
  walls: { colour: 0x9a5a34, alpha: 0.7 },
  standing: { colour: 0x9a5a34, alpha: 1 },
  overgrown: { colour: 0x5d7042, alpha: 1 },
};

/** A building's picture, with its top left corner at 0, 0, and what moves on it; without the art pack, the cells it closes. */
function Building({ name, stage, closed, tileDim, children }: { name: string; stage: BuildingStage; closed: Cells; tileDim: number; children?: ReactNode }) {
  const picture = useArt(name);
  if (picture === undefined) return null;
  if (picture)
    return (
      <>
        <Sprite texture={picture} />
        {children}
      </>
    );
  const draw = (g: PIXI.Graphics) => {
    const { colour, alpha } = PLAIN[stage];
    g.clear().beginFill(colour, alpha);
    for (const [x, y] of closed) g.drawRect(x * tileDim, y * tileDim, tileDim, tileDim);
    g.endFill();
  };
  return <Graphics draw={draw} />;
}

/** Something small, with the top left corner of its first cell at 0, 0. */
export function SmallThing({ picture: { name, x, y, w, h } }: { picture: Drawn }) {
  const picture = useArt(name);
  const drawPlain = useCallback((g: PIXI.Graphics) => void g.clear().beginFill(PLAIN.standing.colour).drawRect(x + 1, y + 1, w - 2, h - 2).endFill(), [x, y, w, h]);
  if (picture === undefined) return null;
  return picture ? <Sprite texture={picture} x={x} y={y} /> : <Graphics draw={drawPlain} />;
}

/** What is lit, frame after frame, over how it is unlit without them. */
function Light({ kind }: { kind: string }) {
  const { name, frames: count, x, y, w, h } = LIGHTS[kind];
  const art = useArt(name);
  const frames = useMemo(() => (art ? Array.from({ length: count }, (_, i) => cut(art.baseTexture, i * w, 0, w, h)) : undefined), [art, count, w, h]);
  if (frames) return <AnimatedSprite textures={frames} isPlaying animationSpeed={SPRITE_SPEED} x={x} y={y} />;
  return art === undefined ? null : <SmallThing picture={THING_PICTURES[kind]} />;
}

type Standing = Pick<PlacedThing, 'id' | 'kind' | 'x' | 'y' | 'site' | 'owner' | 'area'>;

/** What of a lean-to is under whoever sleeps in it: its shadow, and the straw, if there is any. */
function UnderLeanTo({ id, placed }: { id: string; placed: ReadonlyMap<string, PlacedThing> }) {
  const drawShadow = useCallback((g: PIXI.Graphics) => void g.clear().beginFill(0x142814, 0.27).drawEllipse(16, 14, 20, 4).endFill(), []);
  return (
    <>
      <Graphics draw={drawShadow} />
      {strawOf(placed, id) && <SmallThing picture={STRAW_IN_LEAN_TO} />}
    </>
  );
}

function Look({ thing, placed, states, tileDim, winter }: { thing: Standing; placed: ReadonlyMap<string, PlacedThing>; states: ReadonlyMap<string, ThingState>; tileDim: number; winter: boolean }) {
  const { kind, site } = thing;
  if (isBuilding(kind)) {
    const stage = buildingStage(thing);
    return (
      <Building name={winterPicture(buildingPicture(kind, stage), winter)} stage={stage} closed={closedBy({ kind, x: 0, y: 0 })} tileDim={tileDim}>
        {/* An abandoned one has them in its picture, and they stand still. */}
        {kind === MILL && stage === 'standing' && <Sails />}
      </Building>
    );
  }
  if (!site && Object.hasOwn(LIGHTS, kind)) return <Light kind={kind} />;
  if (kind === LEAN_TO && !site) return <UnderLeanTo id={thing.id} placed={placed} />;
  // Straw that is being laid in a lean-to.
  const picture = kind === STRAW_BED && thing.area !== undefined ? STRAW_IN_LEAN_TO : thingPicture(thing, states, facingOf(placed, thing));
  return (
    <Container alpha={site ? UNFINISHED : 1}>
      {picture && <SmallThing picture={picture} />}
      {site && Object.hasOwn(FIRE_PICTURES, kind) && <Fire kind={kind} lit={false} />}
    </Container>
  );
}

const bottomOf = ({ kind, y }: Standing) => y + ((BUILDS[kind] ?? FITTINGS[kind])?.size[1] ?? 1);

type Props = { map: WorldMap; placed: ReadonlyMap<string, PlacedThing>; states: ReadonlyMap<string, ThingState>; area: string | undefined; winter: boolean };

/** All of it in one area: a room's id, or undefined for the town. The nearer is over the further. */
export function Placed({ map: { things, places, tileDim }, placed, states, area, winter }: Props) {
  const publicHouse = area === undefined ? places.find((p) => p.id === PUBLIC_HOUSE_ID) : undefined;
  return (
    <Container>
      {publicHouse && <PublicHouse cells={publicHouse.cells} runDown={isRunDown(states)} tileDim={tileDim} winter={winter} />}
      {things
        .filter((t) => t.area === area && t.kind !== TABLE)
        .map(({ id, kind, cells: [[x, y]] }): Standing => placed.get(id) ?? { id, kind, x, y })
        .filter((t) => t.site || isBuilding(t.kind) || thingPicture(t, states))
        // What is fitted under the roof of a sawmill comes after it.
        .sort((a, b) => bottomOf(a) - bottomOf(b) || Number(!isBuilding(a.kind)) - Number(!isBuilding(b.kind)))
        .map((thing) => (
          <Container key={thing.id} x={thing.x * tileDim} y={thing.y * tileDim}>
            <Look thing={thing} placed={placed} states={states} tileDim={tileDim} winter={winter} />
          </Container>
        ))}
    </Container>
  );
}

/** The public building (town-b4k.10), as well kept as it is. */
function PublicHouse({ cells, runDown, tileDim, winter }: { cells: Cells; runDown: boolean; tileDim: number; winter: boolean }) {
  const [left, top] = [Math.min(...cells.map(([x]) => x)), Math.min(...cells.map(([, y]) => y))];
  return (
    <Container x={left * tileDim} y={top * tileDim}>
      <Building name={winterPicture(PUBLIC_HOUSE_ID + (runDown ? '-run-down' : ''), winter)} stage={runDown ? 'overgrown' : 'standing'} closed={cells.map(([x, y]) => [x - left, y - top])} tileDim={tileDim} />
    </Container>
  );
}
