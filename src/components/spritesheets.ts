import * as PIXI from 'pixi.js';
import { artUrl } from '../art.ts';
import { cut } from '../cut.ts';

// Sprite sheets are parsed once per image and shared by everything that draws from them (the map's
// animated sprites, every character with the same look, every bubble). Parsing adds each frame's
// texture to Pixi's global texture cache under its frame name, and the names repeat across sheets
// (every look has down0, down1, ...), so they are keyed by the image URL here: otherwise Pixi warns
// "Texture added to the cache with an id ... that already had an entry" for each repeated frame.
const sheets = new Map<string, Promise<PIXI.Spritesheet>>();

export function loadSpritesheet(url: string, data: PIXI.ISpritesheetData): Promise<PIXI.Spritesheet> {
  let sheet = sheets.get(url);
  if (!sheet) {
    const key = (frame: string) => `${url}#${frame}`;
    const frames = Object.fromEntries(Object.entries(data.frames).map(([name, f]) => [key(name), f]));
    const animations =
      data.animations &&
      Object.fromEntries(Object.entries(data.animations).map(([name, list]) => [name, list.map(key)]));
    const s = new PIXI.Spritesheet(
      PIXI.BaseTexture.from(artUrl(url), { scaleMode: PIXI.SCALE_MODES.NEAREST }),
      { ...data, frames, animations },
    );
    sheet = s.parse().then(() => {
      for (const list of Object.values(s.animations)) {
        list.forEach(({ baseTexture, frame }, i) => (list[i] = cut(baseTexture, frame.x, frame.y, frame.width, frame.height)));
      }
      return s;
    });
    sheets.set(url, sheet);
  }
  return sheet;
}
