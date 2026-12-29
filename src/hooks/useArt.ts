import * as PIXI from 'pixi.js';
import { useEffect, useState } from 'react';
import { artUrl } from '../art.ts';
import { cut } from '../cut.ts';

// One of the page's pieces of the art pack (public/assets/tiny/ui/<name>.png, npm run art), loaded
// once and shared by everything that draws it.
const loaded = new Map<string, Promise<PIXI.BaseTexture | null>>();
const ready = new Map<string, PIXI.BaseTexture | null>();
/** The picture, or null when this machine has no such art. */
export function loadArt(name: string) {
  let art = loaded.get(name);
  if (!art) {
    art = new Promise((resolve) => {
      const image = new Image();
      const done = (base: PIXI.BaseTexture | null) => {
        ready.set(name, base);
        resolve(base);
      };
      image.onload = () => done(PIXI.BaseTexture.from(image, { scaleMode: PIXI.SCALE_MODES.NEAREST }));
      image.onerror = () => done(null);
      image.src = artUrl(`/ai-town/assets/tiny/ui/${name}.png`);
    });
    loaded.set(name, art);
  }
  return art;
}

const cuts = new Map<string, PIXI.Texture>();

/**
 * The picture, or the part of it from (x, y), w by h. Undefined while it loads, and null when this
 * machine has no such art: draw a plain marker then, never a broken picture.
 */
export function useArt(name: string, part?: { x: number; y: number; w: number; h: number }) {
  const [, setLoads] = useState(0);
  useEffect(() => {
    let live = true;
    if (!ready.has(name)) void loadArt(name).then(() => live && setLoads((n) => n + 1));
    return () => {
      live = false;
    };
  }, [name]);
  const base = ready.get(name);
  if (!base) return base;
  const { x, y, w, h } = part ?? { x: 0, y: 0, w: base.width, h: base.height };
  const key = `${name}:${x},${y},${w},${h}`;
  let piece = cuts.get(key);
  if (!piece) cuts.set(key, (piece = cut(base, x, y, w, h)));
  return piece;
}
