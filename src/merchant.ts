import { HORSE_BEHIND, Step, alongWay } from '../convex/aiTown/merchantPlace';
import { Visit, isPlaying } from '../convex/aiTown/merchant';
import type { Point } from '../convex/util/types';

// How the page draws the visiting merchant and the horse (town-3fb.18); the drawing is in components/Merchant.tsx.

/** Cells a second, as they walk. */
const SPEED = 0.75;
/** More than so many cells behind what the server says, as when the page was in the background, they are put where they are. */
const FAR = 4;

/**
 * How far along their way they are drawn, `dt` ms after they were drawn at `shown`. The server says about once a second how far they
 * are by then: they walk towards that, the faster the further behind, so that their steps are even.
 */
export function follow(shown: number | undefined, walked: number, dt: number): number {
  if (shown === undefined || walked < shown || walked - shown > FAR) return walked;
  const behind = walked - shown;
  return Math.min(walked, shown + (dt / 1000) * SPEED * Math.max(0.6, Math.min(behind, 1.6)));
}

export type Facing = 'down' | 'up' | 'right' | 'left';
const facing = ({ dx, dy }: Step): Facing => (dx > 0 ? 'right' : dx < 0 ? 'left' : dy < 0 ? 'up' : 'down');
/** A figure as it is drawn: which of its sheet's animations, and where, in cells. */
export type Figure = { animation: string; x: number; y: number };

export type DrawnVisit = { merchant: Figure; horse: Figure; notes: boolean; /** The rope between them, which shows as they walk in a line across. */ rope: boolean };
export function drawnVisit(visit: Pick<Visit, 'state' | 'way' | 'flute'>, shown: number): DrawnVisit {
  const [merchant, horse] = [alongWay(visit.way, shown), alongWay(visit.way, shown - HORSE_BEHIND)];
  const walks = shown < visit.way.length - 1 || visit.state !== 'selling';
  const [ahead, behind] = [facing(merchant), facing(horse)];
  const notes = !walks && isPlaying(visit);
  return {
    merchant: { x: merchant.x, y: merchant.y, animation: walks ? `walk_${ahead}` : notes ? 'play' : visit.flute.playing ? 'sit' : 'idle_down' },
    horse: { x: horse.x, y: horse.y, animation: `${walks ? 'walk' : 'idle'}_${behind}` },
    notes,
    rope: walks && ahead === behind && merchant.y === horse.y,
  };
}

/** Whether someone stands behind a figure as tall as these, or within a step of it, so that it is drawn over them. */
export const standsBehind = (figure: Point, { x, y }: Point) => Math.abs(x - figure.x) < 1.6 && y < figure.y - 0.1 && y > figure.y - 2.5;

export type Layer = 'under' | 'over';
/** Whether each is drawn under the characters or over them, for as long as it is in the town; the rope goes with the merchant, if both are. */
export function layersOf({ merchant, horse, rope }: DrawnVisit, width: number, people: Point[]): { merchant?: Layer; horse?: Layer; rope?: Layer } {
  // Beyond the edges of the town there is nothing to see them on.
  const layer = (figure: Point): Layer | undefined => (figure.x <= -1.5 || figure.x >= width + 0.5 ? undefined : people.some((p) => standsBehind(figure, p)) ? 'over' : 'under');
  const [one, other] = [layer(merchant), layer(horse)];
  return { merchant: one, horse: other, rope: rope && other ? one : undefined };
}
