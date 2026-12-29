import { useCallback, useEffect, useRef, useState } from 'react';
import type { Application } from 'pixi.js';
import { noteTrouble } from '../trouble.ts';

const CHECK_MS = 5000;

/** Whether something that is drawn has no place or no size, so that nothing of it is on the screen, nor will be. */
export const isNowhere = ({ x, y, scale }: { x: number; y: number; scale: { x: number; y: number } }) =>
  !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(1 / scale.x) || !Number.isFinite(1 / scale.y);

/**
 * Keeps the picture of the town going. Three things stop it for good with nothing thrown where React sees it: the graphics card is
 * taken from the page and not given back, an error in the middle of a frame, after which Pixi asks for no more, and a view that is nowhere. Each leaves
 * the canvas empty or still, so it is made anew: `key`, `onMount` and `onUnmount` are for Pixi's Stage.
 */
export function useTownPicture() {
  const [key, setKey] = useState(0);
  const app = useRef<Application>();
  const lost = useCallback(() => noteTrouble('picture', 'The graphics card was taken from the page.'), []);
  const onMount = useCallback((now: Application) => {
    app.current = now;
    (now.view as HTMLCanvasElement).addEventListener('webglcontextlost', lost);
  }, []);
  // Pixi gives the graphics card back by itself as a picture ends.
  const onUnmount = useCallback((then: Application) => {
    app.current = undefined;
    (then.view as HTMLCanvasElement).removeEventListener('webglcontextlost', lost);
  }, []);
  useEffect(() => {
    let before: { app?: Application; frame?: number } = {};
    const forget = () => void (before = {});
    const check = () => {
      const now = app.current;
      // A page in the background draws nothing.
      if (!now || document.hidden) return forget();
      const [frame, isLost] = [now.ticker.lastTime, (now.renderer as unknown as { context: { isLost: boolean } }).context.isLost];
      const nowhere = now.stage.children.find(isNowhere);
      if (before.app === now && (isLost || nowhere || before.frame === frame)) {
        const why = isLost ? 'The graphics card did not come back' : nowhere ? `The view was nowhere (x ${nowhere.x}, y ${nowhere.y}, zoom ${nowhere.scale.x}, ${now.screen.width} by ${now.screen.height})` : 'The town was no longer drawn';
        noteTrouble('picture', `${why}: the town is drawn anew.`);
        forget();
        setKey((k) => k + 1);
      } else before = { app: now, frame };
    };
    const id = setInterval(check, CHECK_MS);
    document.addEventListener('visibilitychange', forget);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', forget);
    };
  }, []);
  return { key, onMount, onUnmount };
}
