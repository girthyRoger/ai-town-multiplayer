import * as PIXI from 'pixi.js';

// How far inside its edges a piece of a sheet is read, in the sheet's px. Where the middle of a screen pixel falls just on a
// piece's edge, the graphics card may round to the next piece in the sheet and draw a line of that: whole rows of them showed over
// the map in a window of an odd height (town-bf5). It is far more than that rounding, and too little to see.
const INSET = 1 / 32;

/** The piece of a sheet from (x, y), w by h px, and drawn as big as that. Every piece cut from a sheet is made here. */
export const cut = (sheet: PIXI.BaseTexture, x: number, y: number, w: number, h: number) =>
  // With both `orig` and `trim`, Pixi draws it at its full size whatever is read.
  new PIXI.Texture(
    sheet,
    new PIXI.Rectangle(x + INSET, y + INSET, w - 2 * INSET, h - 2 * INSET),
    new PIXI.Rectangle(0, 0, w, h),
    new PIXI.Rectangle(0, 0, w, h),
  );
