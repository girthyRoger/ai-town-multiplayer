import * as PIXI from 'pixi.js';
import { AnimatedSprite, Container, Graphics, Sprite } from '@pixi/react';
import { useCallback, useEffect, useState } from 'react';
import { BUILDS, closedBy } from '../../convex/aiTown/builds.ts';
import { FIRE_PIT } from '../../convex/aiTown/fires.ts';
import type { Placed as PlacedThing } from '../../convex/aiTown/placed.ts';
import type { ThingDef } from '../../convex/aiTown/things.ts';
import { buildingStage, isBuilding } from '../buildings.ts';
import { useArt } from '../hooks/useArt.ts';
import { BuildingStage, THING_PICTURES, buildingPicture } from '../pictures.ts';
import { Fire } from './Campfire.tsx';
import { MAP_SHEETS, SPRITE_SPEED } from './PixiStaticMap.tsx';
import { loadSpritesheet } from './spritesheets.ts';

// What players put up (epics town-p59, town-b4k, town-beo): buildings, the sites of those, and small things. The map is drawn once and
// has none of it, so each is a picture of its own here, over the ground and under the trees and everyone in the town. Nobody
// stands on the cells of a building, and everyone on a site is in front of it, so nothing has to be drawn over them. A campfire
// that is built is drawn with the map's own (Campfire.tsx).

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

/** A building at some stage, with its top left corner at 0, 0. */
function Building({ kind, stage, tileDim }: { kind: string; stage: BuildingStage; tileDim: number }) {
  const picture = useArt(buildingPicture(kind, stage));
  const drawPlain = useCallback(
    (g: PIXI.Graphics) => {
      const { colour, alpha } = PLAIN[stage];
      g.clear().beginFill(colour, alpha);
      for (const [x, y] of closedBy({ kind, x: 0, y: 0 })) g.drawRect(x * tileDim, y * tileDim, tileDim, tileDim);
      g.endFill();
    },
    [kind, stage, tileDim],
  );
  if (picture === undefined) return null;
  return (
    <>
      {picture ? <Sprite texture={picture} /> : <Graphics draw={drawPlain} />}
      {/* An abandoned one has them in its picture, and they stand still. */}
      {picture && kind === MILL && stage === 'standing' && <Sails />}
    </>
  );
}

/** Something small, with the top left corner of its cell at 0, 0. */
function SmallThing({ kind, tileDim }: { kind: string; tileDim: number }) {
  const { name, x, y, w, h } = THING_PICTURES[kind];
  const picture = useArt(name);
  const drawPlain = useCallback((g: PIXI.Graphics) => void g.clear().beginFill(PLAIN.standing.colour).drawRect(1, tileDim - h + 4, w - 2, h - 6).endFill(), [tileDim, w, h]);
  if (picture === undefined) return null;
  return picture ? <Sprite texture={picture} x={x} y={y} /> : <Graphics draw={drawPlain} />;
}

function Look({ kind, site, owner, tileDim }: Pick<PlacedThing, 'kind' | 'site' | 'owner'> & { tileDim: number }) {
  if (isBuilding(kind)) return <Building kind={kind} stage={buildingStage({ kind, site, owner })} tileDim={tileDim} />;
  if (kind === FIRE_PIT) {
    return site ? (
      <Container y={tileDim} alpha={UNFINISHED}>
        <Fire lit={false} />
      </Container>
    ) : null;
  }
  return kind in THING_PICTURES ? (
    <Container alpha={site ? UNFINISHED : 1}>
      <SmallThing kind={kind} tileDim={tileDim} />
    </Container>
  ) : null;
}

const bottomOf = ({ kind, y }: PlacedThing) => y + (BUILDS[kind]?.size[1] ?? 1);

/** All of it in one area: a room's id, or undefined for the town. The nearer is over the further. */
export function Placed({ things, placed, area, tileDim }: { things: ThingDef[]; placed: ReadonlyMap<string, PlacedThing>; area: string | undefined; tileDim: number }) {
  return (
    <Container>
      {things
        .filter((t) => t.area === area)
        .flatMap((t) => placed.get(t.id) ?? [])
        // What is fitted under the roof of a sawmill comes after it.
        .sort((a, b) => bottomOf(a) - bottomOf(b) || Number(!isBuilding(a.kind)) - Number(!isBuilding(b.kind)))
        .map(({ id, kind, x, y, site, owner }) => (
          <Container key={id} x={x * tileDim} y={y * tileDim}>
            <Look kind={kind} site={site} owner={owner} tileDim={tileDim} />
          </Container>
        ))}
    </Container>
  );
}
