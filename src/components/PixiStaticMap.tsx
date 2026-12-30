import { PixiComponent, applyDefaultProps } from '@pixi/react';
import * as PIXI from 'pixi.js';
import { WorldMap } from '../../convex/aiTown/worldMap';
import * as tinyWaterfall from '../../data/animations/tiny-waterfall.json';
import * as tinyWindmill from '../../data/animations/tiny-windmill.json';
import * as tinyTrees from '../../data/animations/tiny-trees.json';
import tinyShore from '../../data/animations/tiny-shore.json';
import { loadSpritesheet } from './spritesheets.ts';
import { artUrl } from '../art.ts';
import { WINTER_SHEETS, inWinter, winterPicture } from '../winterLook.ts';
import { cut } from '../cut.ts';
import { treeOf } from '../../convex/aiTown/trees.ts';
import { Region, changedCells, felledTrees, tilesAt } from '../ground.ts';
import { loadArt } from '../hooks/useArt.ts';

// The town's art is built from the licensed Tiny Farm RPG pack by `npm run art` into
// /ai-town/assets/tiny/ (never committed); data/animations/*.json hold only frame positions.
export const MAP_SHEETS: Record<string, { spritesheet: any; url: string }> = {
  'tiny-waterfall.json': {
    spritesheet: tinyWaterfall,
    url: '/ai-town/assets/tiny/tiny-waterfall.png',
  },
  'tiny-windmill.json': {
    spritesheet: tinyWindmill,
    url: '/ai-town/assets/tiny/tiny-windmill.png',
  },
  'tiny-trees.json': { spritesheet: tinyTrees, url: '/ai-town/assets/tiny/tiny-trees.png' },
};

// The stump of a felled tree (town-8lk.2), in place of its sprite and as big, so that what stands in front of one still
// does of the other. The pictures `stump-maple` and `stump-pine` are 32 x 48.
const TREES = 'tiny-trees.json';
const stumpPicture = (animation: string) => (animation.startsWith('pine') ? 'stump-pine' : 'stump-maple');
const BARK = 0x6d4526;
const CUT = 0xc89a5e;

function stumpOf({ w, h, animation }: { w: number; h: number; animation: string }, winter: boolean) {
  const stump = new PIXI.Container();
  void loadArt(winterPicture(stumpPicture(animation), winter)).then((art) => {
    if (stump.destroyed) return;
    if (art) return void stump.addChild(new PIXI.Sprite(new PIXI.Texture(art)));
    // Without the art pack: a plain stump at the trunk's foot.
    const g = new PIXI.Graphics();
    g.beginFill(BARK).drawRect(w / 2 - 6, h - 11, 12, 8).endFill();
    g.beginFill(BARK).drawEllipse(w / 2, h - 3, 6, 2).endFill();
    g.lineStyle(1, BARK).beginFill(CUT).drawEllipse(w / 2, h - 11, 6, 3).endFill();
    stump.addChild(g);
  });
  return stump;
}

// The trees that are felled, and how each looks now (src/ground.ts).
type Felled = ReturnType<typeof felledTrees>;
// Shows a drawn map as it is now: its trees, and the ground that is other than it was drawn.
const showAsNow = new WeakMap<PIXI.Container, (map: WorldMap, felled: Felled) => void>();

// Map sprites play at 6 frames a second (60 fps ticker).
export const SPRITE_SPEED = 0.1;

// Tiles that animate in place: atlas index -> its frames. The shore's water line rises and falls
// (the pack's 4 frames of its grass-water edge set), a little over 3 frames a second.
const TILE_ANIMATIONS = [{ data: tinyShore, speed: 0.055 }];

function tileAnimationTextures(): Map<number, { textures: PIXI.Texture[]; speed: number }> {
  const out = new Map<number, { textures: PIXI.Texture[]; speed: number }>();
  for (const { data, speed } of TILE_ANIMATIONS) {
    const bt = PIXI.BaseTexture.from(artUrl(data.image), { scaleMode: PIXI.SCALE_MODES.NEAREST });
    const T = data.tileSize;
    for (const [index, column] of Object.entries(data.tiles as Record<string, number>)) {
      const textures = [];
      for (let f = 0; f < data.frames; f++) {
        textures.push(cut(bt, column * T, f * T, T, T));
      }
      out.set(Number(index), { textures, speed });
    }
  }
  return out;
}

// The grid holds the town and, east of it, the rooms inside buildings (town-4rn.4); only one of them, the
// `region`, is ever drawn, so no zoom or pan can show another: remount (a new `key`) to draw a different one, or for the
// `winter` to come or go. That has an atlas and sheets of its own, laid out as the others (tools/art/build.mjs).
//
// Its children are drawn over its tiles and under its trees (Placed.tsx), so that a tree in front of a building that a player put
// up is over it, as it is over one of the map's own.
export const PixiStaticMap = PixiComponent('StaticMap', {
  create: (props: { map: WorldMap; region: Region; felled: Felled; winter: boolean; [k: string]: any }) => {
    const map = props.map;
    const { region, winter } = props;
    const inRegion = (x: number, y: number) => x >= region.x0 && x <= region.x1 && y >= region.y0 && y <= region.y1;
    const numxtiles = Math.floor(map.tileSetDimX / map.tileDim);
    const numytiles = Math.floor(map.tileSetDimY / map.tileDim);
    const bt = PIXI.BaseTexture.from(artUrl(winter ? inWinter(map.tileSetUrl) : map.tileSetUrl), {
      scaleMode: PIXI.SCALE_MODES.NEAREST,
    });

    const tiles: PIXI.Texture[] = [];
    for (let x = 0; x < numxtiles; x++) {
      for (let y = 0; y < numytiles; y++) {
        tiles[x + y * numxtiles] = cut(bt, x * map.tileDim, y * map.tileDim, map.tileDim, map.tileDim);
      }
    }
    // The water line of a frozen lake stands still.
    const animatedTiles = winter ? new Map<number, never>() : tileAnimationTextures();

    const container = new PIXI.Container();
    container.sortableChildren = true;
    const ground = new PIXI.Container();
    container.addChild(ground);
    const tileSprite = (tile: number) => {
      const animated = animatedTiles.get(tile);
      if (!animated) return new PIXI.Sprite(tiles[tile]);
      // All created now and driven by the shared ticker, so every shore tile moves in step.
      const sprite = new PIXI.AnimatedSprite(animated.textures);
      sprite.animationSpeed = animated.speed;
      sprite.play();
      return sprite;
    };
    const drawn = new Map<string, PIXI.Sprite[]>();
    // What lies on a cell, in place of what was drawn there.
    const drawCell = (from: WorldMap, x: number, y: number) => {
      const key = `${x},${y}`;
      drawn.get(key)?.forEach((sprite) => sprite.destroy());
      const sprites = tilesAt(from, x, y).map((tile) => {
        const sprite = tileSprite(tile);
        sprite.position.set(x * map.tileDim, y * map.tileDim);
        return sprite;
      });
      drawn.set(key, sprites);
      if (sprites.length) ground.addChild(...sprites);
    };
    for (let y = region.y0; y <= region.y1; y++) for (let x = region.x0; x <= region.x1; x++) drawCell(map, x, y);

    // Animated sprites (waterfall, windmill sails, trees) share one container, drawn in order of
    // their bottom edge (then map order) so a nearer sprite overlaps a farther one whatever its sheet.
    const sprites = new PIXI.Container();
    sprites.sortableChildren = true;
    sprites.zIndex = 1;
    container.addChild(sprites);
    const order = new Map(
      map.animatedSprites
        .map((s, i) => ({ s, i }))
        .sort((a, b) => a.s.y + a.s.h - (b.s.y + b.s.h) || a.i - b.i)
        .map(({ s }, rank) => [s, rank]),
    );
    const trees = new Map<string, { sprite: (typeof map.animatedSprites)[number]; standing?: PIXI.Sprite; stump?: PIXI.Container }>();
    let felled = props.felled;
    const show = (id: string) => {
      const tree = trees.get(id)!;
      const look = felled.get(id);
      if (look === 'stump' && !tree.stump) {
        tree.stump = stumpOf(tree.sprite, winter);
        tree.stump.position.set(tree.sprite.x, tree.sprite.y);
        tree.stump.zIndex = order.get(tree.sprite)!;
        sprites.addChild(tree.stump);
      }
      if (tree.stump) tree.stump.visible = look === 'stump';
      if (tree.standing) tree.standing.visible = !look;
    };
    for (const sprite of map.animatedSprites) {
      if (!inRegion(Math.floor(sprite.x / map.tileDim), Math.floor((sprite.y + sprite.h - 1) / map.tileDim))) continue;
      const animation = MAP_SHEETS[sprite.sheet];
      if (!animation) {
        console.error('Could not find animation', sprite.sheet);
        continue;
      }
      const treeId = sprite.sheet === TREES ? treeOf(sprite, map.tileDim) : undefined;
      if (treeId) {
        trees.set(treeId, { sprite });
        show(treeId);
      }
      // Each sheet is parsed once, however often the map is created.
      const url = winter && WINTER_SHEETS.has(sprite.sheet) ? inWinter(animation.url) : animation.url;
      void loadSpritesheet(url, animation.spritesheet).then((spriteSheet) => {
        const pixiAnimation = spriteSheet.animations[sprite.animation];
        if (!pixiAnimation) {
          console.error('Failed to load animation', sprite);
          return;
        }
        const pixiSprite = new PIXI.AnimatedSprite(pixiAnimation);
        pixiSprite.animationSpeed = SPRITE_SPEED;
        pixiSprite.autoUpdate = true;
        pixiSprite.x = sprite.x;
        pixiSprite.y = sprite.y;
        pixiSprite.width = sprite.w;
        pixiSprite.height = sprite.h;
        pixiSprite.zIndex = order.get(sprite)!;
        sprites.addChild(pixiSprite);
        pixiSprite.play();
        if (treeId) {
          trees.get(treeId)!.standing = pixiSprite;
          show(treeId);
        }
      });
    }
    let shown = map;
    showAsNow.set(container, (now, felledNow) => {
      if (now !== shown) for (const { x, y } of changedCells(shown, now, region)) drawCell(now, x, y);
      shown = now;
      const changed = [...trees.keys()].filter((id) => felledNow.get(id) !== felled.get(id));
      felled = felledNow;
      changed.forEach(show);
    });

    container.x = 0;
    container.y = 0;

    // Set the hit area manually to ensure `pointerdown` events are delivered to this container.
    container.interactive = true;
    container.hitArea = new PIXI.Rectangle(
      region.x0 * map.tileDim,
      region.y0 * map.tileDim,
      (region.x1 - region.x0 + 1) * map.tileDim,
      (region.y1 - region.y0 + 1) * map.tileDim,
    );

    return container;
  },

  applyProps: (instance, oldProps, newProps) => {
    applyDefaultProps(instance, oldProps, newProps);
    showAsNow.get(instance)?.(newProps.map, newProps.felled);
  },
});
