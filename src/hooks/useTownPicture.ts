import { useCallback, useEffect, useRef, useState } from 'react';
import type { Application } from 'pixi.js';
import { noteTrouble } from '../trouble.ts';

const CHECK_MS = 5000;

/**
 * Keeps the picture of the town going. Two things stop it for good with nothing thrown where React sees it: the graphics card is
 * taken from the page and not given back, and an error in the middle of a frame, after which Pixi asks for no more. Either leaves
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
      if (before.app === now && (isLost || before.frame === frame)) {
        noteTrouble('picture', isLost ? 'The graphics card did not come back: the town is drawn anew.' : 'The town was no longer drawn: it is drawn anew.');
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
