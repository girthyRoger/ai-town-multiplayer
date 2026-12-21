import { Graphics, useTick } from '@pixi/react';
import * as PIXI from 'pixi.js';
import { useCallback, useRef } from 'react';
import { Clock, timeOfDay } from '../../convex/aiTown/clock.ts';
import { fromRgb, mix, skyLight, toRgb } from '../sky.ts';

// How fast the light shown follows the light the clock asks for: half of the way in this long.
// The clock arrives from the server in steps, and a host can move it; either way the town never
// jumps from one light to another.
const HALF_WAY_MS = 600;

// The light over the town (src/sky.ts): a sheet over the whole view that multiplies what is under
// it by the sky's colour, eased every frame. It takes no taps: left to the default it would be hit
// before the characters under it, and nobody could be selected at night.
export function Sky({ clock }: { clock: Clock | undefined }) {
  const sheet = useRef<PIXI.Graphics>(null);
  const shown = useRef<[number, number, number]>();
  const wanted = toRgb(skyLight(timeOfDay(clock)));
  useTick((_, ticker) => {
    const g = sheet.current;
    if (!g) return;
    // The first frame shows the light as it is: a page opened at night opens dark.
    const share = shown.current ? 1 - Math.pow(0.5, ticker.deltaMS / HALF_WAY_MS) : 1;
    shown.current = mix(shown.current ?? wanted, wanted, share);
    const tint = fromRgb(shown.current);
    g.tint = tint;
    g.visible = tint !== 0xffffff;
  });
  const draw = useCallback((g: PIXI.Graphics) => {
    g.clear();
    g.beginFill(0xffffff);
    // Far beyond any screen: trees that hang over the map's edge and the sky round the town take
    // the light with it.
    g.drawRect(-20000, -20000, 40000, 40000);
    g.endFill();
  }, []);
  return <Graphics ref={sheet} draw={draw} blendMode={PIXI.BLEND_MODES.MULTIPLY} eventMode="none" visible={false} />;
}
