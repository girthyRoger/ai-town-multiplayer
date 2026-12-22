// A need's meter (town-f51; energy: town-4rn.8): the pack's bar with an icon socket, its green fill
// as long as the need is met, and the need's icon in the socket. No numbers. The pieces are built by
// npm run art (data/art/manifest.json, "ui"); the pixels are scaled by whole numbers so they stay
// crisp. NEED_METERS is the one list of the needs the page shows: a new one is a line there.
import { Player } from '../../convex/aiTown/player.ts';
import { artUrl } from '../art.ts';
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
type Icon = { image: string; w: number; h: number; top: number } | { glyph: string };
export type NeedMeterDef = {
  id: string;
  label: string;
  icon: Icon;
  // Said when the meter is empty.
  empty: string;
  // The need's level, 0 to 100; undefined when this character does not have the need.
  value: (player: Player) => number | undefined;
};
export const NEED_METERS: NeedMeterDef[] = [
  { id: 'hunger', label: 'Hunger', icon: { image: 'meter-icon', w: 10, h: 8, top: -1 }, empty: 'Starving', value: (p) => p.hunger?.value },
  { id: 'energy', label: 'Energy', icon: { image: 'energy-icon', w: 10, h: 9, top: -1 }, empty: 'Exhausted', value: (p) => p.energy?.value },
];

export default function NeedMeter({ need, value, scale }: { need: NeedMeterDef; value: number; scale: number }) {
  const k = scale;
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
      <img
        src={artUrl(`${UI}/meter-frame.png`)}
        alt=""
        className="absolute"
        style={{ ...pixelated, left: 0, top: TOP * k, width: FRAME.w * k, height: FRAME.h * k }}
      />
      <div
        className="absolute overflow-hidden"
        style={{ left: TRACK.x * k, top: (TOP + TRACK.y) * k, width: filled * k, height: TRACK.h * k }}
      >
        <img
          src={artUrl(`${UI}/meter-fill.png`)}
          alt=""
          style={{ ...pixelated, width: TRACK.w * k, height: TRACK.h * k, maxWidth: 'none' }}
        />
      </div>
      {'image' in need.icon ? (
        <img
          src={artUrl(`${UI}/${need.icon.image}.png`)}
          alt=""
          className="absolute"
          style={{
            ...pixelated,
            left: (SOCKET.x + Math.floor((SOCKET.w - need.icon.w) / 2)) * k,
            top: (TOP + need.icon.top) * k,
            width: need.icon.w * k,
            height: need.icon.h * k,
          }}
        />
      ) : (
        <span
          aria-hidden
          className="absolute font-display text-brown-100 flex items-center justify-center"
          style={{ left: SOCKET.x * k, top: TOP * k, width: SOCKET.w * k, height: FRAME.h * k, fontSize: FRAME.h * k, lineHeight: 1, paddingTop: k }}
        >
          {need.icon.glyph}
        </span>
      )}
    </div>
  );
}
