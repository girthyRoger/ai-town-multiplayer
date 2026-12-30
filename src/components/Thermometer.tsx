// The one picture of temperature on the page: on the card of the time of day, and in the socket of the warmth meter. Its pixels are
// our own, drawn here, as the art pack has none. The colour of what is in it is the word for how warm it is.
import { WarmthState } from '../../convex/aiTown/cold.ts';

export const WARMTH_COLOURS: Record<WarmthState, string> = { warm: '#ef8f3c', cold: '#8fd0f0', freezing: '#4d8fe0' };

// o: the edge, w: the glass, r: what is in it.
const ROWS = ['..oo..', '.owwo.', '.owwo.', '.orwo.', '.orwo.', '.orwo.', 'orrrro', 'orrrro', '.oooo.'];
export const THERMOMETER = { w: ROWS[0].length, h: ROWS.length };

export default function Thermometer({ state, scale: k }: { state: WarmthState; scale: number }) {
  const colours: Record<string, string> = { o: '#1c0a18', w: '#efe0cc', r: WARMTH_COLOURS[state] };
  return (
    <svg aria-hidden className="block shrink-0" width={THERMOMETER.w * k} height={THERMOMETER.h * k} viewBox={`0 0 ${THERMOMETER.w} ${THERMOMETER.h}`} shapeRendering="crispEdges">
      {ROWS.flatMap((row, y) => [...row].map((c, x) => c !== '.' && <rect key={`${x},${y}`} x={x} y={y} width={1} height={1} fill={colours[c]} />))}
    </svg>
  );
}
