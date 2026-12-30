// A need's meter (town-f51; energy: town-4rn.8): the pack's bar with an icon socket, its green fill
// as long as the need is met, and the need's icon in the socket. No numbers. The pieces are built by
// npm run art (data/art/manifest.json, "ui"); the pixels are scaled by whole numbers so they stay
// crisp. NEED_METERS is the one list of the needs the page shows: a new one is a line there. Health
// (town-0jt.1) is one of them here, with a fill of its own. The order is the user's choice.
import { useState } from 'react';
import { Player } from '../../convex/aiTown/player.ts';
import { COLD_AT, FREEZING_AT, warmthState } from '../../convex/aiTown/cold.ts';
import { artUrl } from '../art.ts';
import Thermometer, { THERMOMETER, WARMTH_COLOURS } from './Thermometer.tsx';

const UI = '/ai-town/assets/tiny/ui';

// Pixel positions on the 42x7 frame: the track the fill runs along, and the socket an icon sits in
// (columns 32-41). An icon may stand out of the frame by a row above and a row below, as the
// pack's own do, so every meter is that much taller than the frame and they all line up.
const FRAME = { w: 42, h: 7 };
const TRACK = { x: 4, y: 2, w: 27, h: 3 };
const SOCKET = { x: 32, w: 10 };
const OVERHANG = 1;
// The frame's top row, in meter rows.
const TOP = OVERHANG;

const pixelated = { imageRendering: 'pixelated' as const };

// What goes in the socket: a picture built by npm run art (data/art/manifest.json, "ui"), with its
// size in pixels and the frame row its top sits on (-1: one row above the frame); or a letter
// drawn in the page's font while a need has no picture of its own.
// A picture's own `glyph` stands in for it where the art is not there.
type Icon = { image: string; w: number; h: number; top: number; glyph?: string } | { glyph: string } | 'thermometer';
export type NeedMeterDef = {
  id: string;
  label: string;
  icon: Icon;
  // What fills the track, as long as the track is: a picture, and the plain colour under it.
  fill?: { image: string; colour: string };
  // In place of a picture, a plain colour that goes with how the character is; and where on the track its words begin, marked.
  colour?: (player: Player) => string;
  marks?: number[];
  // Said when the meter is empty.
  empty: string;
  // The need's level, 0 to 100; undefined when this character does not have the need.
  value: (player: Player) => number | undefined;
};
export const NEED_METERS: NeedMeterDef[] = [
  // Only of players who have it (town-0jt.1).
  {
    id: 'health',
    label: 'Health',
    icon: { image: 'health-icon', w: 10, h: 8, top: -1, glyph: '+' },
    fill: { image: 'health-fill', colour: '#c8453b' },
    empty: 'No health left',
    value: (p) => p.health?.value,
  },
  { id: 'energy', label: 'Energy', icon: { image: 'energy-icon', w: 10, h: 9, top: -1 }, empty: 'Exhausted', value: (p) => p.energy?.value },
  { id: 'hunger', label: 'Hunger', icon: { image: 'meter-icon', w: 10, h: 8, top: -1 }, empty: 'Starving', value: (p) => p.hunger?.value },
  // Only while a hard winter is on (cold.ts): nobody has it else.
  { id: 'warmth', label: 'Warmth', icon: 'thermometer', colour: (p) => WARMTH_COLOURS[warmthState(p.warmth)], marks: [FREEZING_AT, COLD_AT], empty: 'Frozen through', value: (p) => p.warmth?.value },
];
const FILL = { image: 'meter-fill', colour: '#6faa3c' };

export default function NeedMeter({ need, player, value, scale }: { need: NeedMeterDef; player: Player; value: number; scale: number }) {
  const k = scale;
  const plain = need.colour?.(player);
  const fill = need.fill ?? FILL;
  const { icon } = need;
  const [missing, setMissing] = useState(false);
  const filled = Math.round((Math.max(0, Math.min(100, value)) / 100) * TRACK.w);
  return (
    <div
      className="relative shrink-0"
      style={{ width: FRAME.w * k, height: (FRAME.h + 2 * OVERHANG) * k }}
      role="meter"
      aria-label={need.label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value)}
      title={value <= 0 ? need.empty : undefined}
    >
      <div className="absolute" style={{ left: TRACK.x * k, top: (TOP + TRACK.y) * k, width: TRACK.w * k, height: TRACK.h * k, background: '#1c0a18' }} />
      <img
        src={artUrl(`${UI}/meter-frame.png`)}
        alt=""
        className="absolute"
        style={{ ...pixelated, left: 0, top: TOP * k, width: FRAME.w * k, height: FRAME.h * k }}
      />
      <div
        className="absolute overflow-hidden"
        style={{ left: TRACK.x * k, top: (TOP + TRACK.y) * k, width: filled * k, height: TRACK.h * k, background: plain ?? fill.colour }}
      >
        {!plain && <img
          src={artUrl(`${UI}/${fill.image}.png`)}
          alt=""
          style={{ ...pixelated, width: TRACK.w * k, height: TRACK.h * k, maxWidth: 'none' }}
        />}
      </div>
      {need.marks?.map((at) => (
        <div key={at} className="absolute bg-white" style={{ left: (TRACK.x + Math.round((at / 100) * TRACK.w)) * k, top: (TOP + TRACK.y - 1) * k, width: k, height: (TRACK.h + 2) * k }} />
      ))}
      {icon === 'thermometer' ? (
        <div className="absolute" style={{ left: (SOCKET.x + Math.floor((SOCKET.w - THERMOMETER.w) / 2)) * k, top: 0 }}>
          <Thermometer state={warmthState(player.warmth)} scale={k} />
        </div>
      ) : 'image' in icon && !(missing && icon.glyph) ? (
        <img
          src={artUrl(`${UI}/${icon.image}.png`)}
          alt=""
          onError={() => setMissing(true)}
          className="absolute"
          style={{
            ...pixelated,
            left: (SOCKET.x + Math.floor((SOCKET.w - icon.w) / 2)) * k,
            top: (TOP + icon.top) * k,
            width: icon.w * k,
            height: icon.h * k,
          }}
        />
      ) : (
        <span
          aria-hidden
          className="absolute font-display text-brown-100 flex items-center justify-center"
          style={{ left: SOCKET.x * k, top: TOP * k, width: SOCKET.w * k, height: FRAME.h * k, fontSize: FRAME.h * k, lineHeight: 1, paddingTop: k }}
        >
          {icon.glyph}
        </span>
      )}
    </div>
  );
}
