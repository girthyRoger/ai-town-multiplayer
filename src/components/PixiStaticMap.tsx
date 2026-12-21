import { PixiComponent, applyDefaultProps } from '@pixi/react';
import * as PIXI from 'pixi.js';
import { WorldMap } from '../../convex/aiTown/worldMap';
import * as tinyWaterfall from '../../data/animations/tiny-waterfall.json';
import * as tinyWindmill from '../../data/animations/tiny-windmill.json';
import * as tinyTrees from '../../data/animations/tiny-trees.json';
import tinyShore from '../../data/animations/tiny-shore.json';
import { loadSpritesheet } from './spritesheets.ts';
import { artUrl } from '../art.ts';

// The town's art is built from the licensed Tiny Farm RPG pack by `npm run art` into
// /ai-town/assets/tiny/ (never committed); data/animations/*.json hold only frame positions.
const animations: Record<string, { spritesheet: any; url: string }> = {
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

// Map sprites play at 6 frames a second (60 fps ticker).
const SPRITE_SPEED = 0.1;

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
        textures.push(new PIXI.Texture(bt, new PIXI.Rectangle(column * T, f * T, T, T)));
      }
      out.set(Number(index), { textures, speed });
    }
  }
  return out;
}

// A rectangle of the map's cells, edges included. The grid holds the town and, east of it, the
// rooms inside buildings (town-4rn.4); only one of them is ever drawn, so no zoom or pan can show
// another: remount (a new `key`) to draw a different region.
export type Region = { x0: number; y0: number; x1: number; y1: number };

export const PixiStaticMap = PixiComponent('StaticMap', {
  create: (props: { map: WorldMap; region: Region; [k: string]: any }) => {
    const map = props.map;
    const region = props.region;
    const inRegion = (x: number, y: number) => x >= region.x0 && x <= region.x1 && y >= region.y0 && y <= region.y1;
    const numxtiles = Math.floor(map.tileSetDimX / map.tileDim);
    const numytiles = Math.floor(map.tileSetDimY / map.tileDim);
    const bt = PIXI.BaseTexture.from(artUrl(map.tileSetUrl), {
      scaleMode: PIXI.SCALE_MODES.NEAREST,
    });

    const tiles = [];
    for (let x = 0; x < numxtiles; x++) {
      for (let y = 0; y < numytiles; y++) {
        tiles[x + y * numxtiles] = new PIXI.Texture(
          bt,
          new PIXI.Rectangle(x * map.tileDim, y * map.tileDim, map.tileDim, map.tileDim),
        );
      }
    }
    const animatedTiles = tileAnimationTextures();
    const screenxtiles = map.bgTiles[0].length;
    const screenytiles = map.bgTiles[0][0].length;

    const container = new PIXI.Container();
    const allLayers = [...map.bgTiles, ...map.objectTiles];

    // blit bg & object layers of map onto canvas
    for (let i = 0; i < screenxtiles * screenytiles; i++) {
      const x = i % screenxtiles;
      const y = Math.floor(i / screenxtiles);
      if (!inRegion(x, y)) continue;
      const xPx = x * map.tileDim;
      const yPx = y * map.tileDim;

      // Add all layers of backgrounds.
      for (const layer of allLayers) {
        const tileIndex = layer[x][y];
        // Some layers may not have tiles at this location.
        if (tileIndex === -1) continue;
        const animated = animatedTiles.get(tileIndex);
        let ctile: PIXI.Sprite;
        if (animated) {
          // All created now and driven by the shared ticker, so every shore tile moves in step.
          const sprite = new PIXI.AnimatedSprite(animated.textures);
          sprite.animationSpeed = animated.speed;
          sprite.play();
          ctile = sprite;
        } else {
          ctile = new PIXI.Sprite(tiles[tileIndex]);
        }
        ctile.x = xPx;
        ctile.y = yPx;
        container.addChild(ctile);
      }
    }

    // Animated sprites (waterfall, windmill sails, trees) share one container, drawn in order of
    // their bottom edge (then map order) so a nearer sprite overlaps a farther one whatever its sheet.
    const sprites = new PIXI.Container();
    sprites.sortableChildren = true;
    container.addChild(sprites);
    const order = new Map(
      map.animatedSprites
        .map((s, i) => ({ s, i }))
        .sort((a, b) => a.s.y + a.s.h - (b.s.y + b.s.h) || a.i - b.i)
        .map(({ s }, rank) => [s, rank]),
    );
    for (const sprite of map.animatedSprites) {
      if (!inRegion(Math.floor(sprite.x / map.tileDim), Math.floor((sprite.y + sprite.h - 1) / map.tileDim))) continue;
      const animation = animations[sprite.sheet];
      if (!animation) {
        console.error('Could not find animation', sprite.sheet);
        continue;
      }
      // Each sheet is parsed once, however often the map is created.
      void loadSpritesheet(animation.url, animation.spritesheet).then((spriteSheet) => {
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
      });
    }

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
  },
});
