// A need's meter (town-f51; energy: town-4rn.8): the pack's bar with an icon socket, its green fill
// as long as the need is met, and the need's icon in the socket. No numbers. The pieces are built by
// npm run art (data/art/manifest.json, "ui"); the pixels are scaled by whole numbers so they stay
// crisp. NEED_METERS is the one list of the needs the page shows: a new one is a line there.
import { Player } from '../../convex/aiTown/player.ts';
const UI = '/ai-town/assets/tiny/ui';

// Pixel positions on the 42x7 frame: the track the fill runs along, and where the icon sits (its
// left on the socket's first column, its bottom row on the frame's bottom row, one pixel lower
// than the pack's own heart: decided with the user).
const FRAME = { w: 42, h: 7 };
const TRACK = { x: 4, y: 2, w: 27, h: 3 };
const ICON = { x: 32, w: 10, h: 8, bottom: 6 };
// The icon rises one pixel above the frame, so the meter is one pixel taller than the frame.
const TOP = ICON.h - 1 - ICON.bottom;

const pixelated = { imageRendering: 'pixelated' as const };

// What goes in the socket: a picture built by npm run art, or a letter drawn in the page's font
// while a need has no picture of its own.
type Icon = { image: string } | { glyph: string };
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
  { id: 'hunger', label: 'Hunger', icon: { image: 'meter-icon' }, empty: 'Fainted', value: (p) => p.hunger?.value },
  { id: 'energy', label: 'Energy', icon: { glyph: 'z' }, empty: 'Exhausted', value: (p) => p.energy?.value },
];

export default function NeedMeter({ need, value, scale }: { need: NeedMeterDef; value: number; scale: number }) {
  const k = scale;
  const filled = Math.round((Math.max(0, Math.min(100, value)) / 100) * TRACK.w);
  return (
    <div
      className="relative shrink-0"
      style={{ width: FRAME.w * k, height: (FRAME.h + TOP) * k }}
      role="meter"
      aria-label={need.label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value)}
      title={value <= 0 ? need.empty : undefined}
    >
      <img
        src={`${UI}/meter-frame.png`}
        alt=""
        className="absolute"
        style={{ ...pixelated, left: 0, top: TOP * k, width: FRAME.w * k, height: FRAME.h * k }}
      />
      <div
        className="absolute overflow-hidden"
        style={{ left: TRACK.x * k, top: (TOP + TRACK.y) * k, width: filled * k, height: TRACK.h * k }}
      >
        <img
          src={`${UI}/meter-fill.png`}
          alt=""
          style={{ ...pixelated, width: TRACK.w * k, height: TRACK.h * k, maxWidth: 'none' }}
        />
      </div>
      {'image' in need.icon ? (
        <img
          src={`${UI}/${need.icon.image}.png`}
          alt=""
          className="absolute"
          style={{ ...pixelated, left: ICON.x * k, top: 0, width: ICON.w * k, height: ICON.h * k }}
        />
      ) : (
        <span
          aria-hidden
          className="absolute font-display text-brown-100 flex items-center justify-center"
          style={{ left: ICON.x * k, top: TOP * k, width: ICON.w * k, height: FRAME.h * k, fontSize: FRAME.h * k, lineHeight: 1, paddingTop: k }}
        >
          {need.icon.glyph}
        </span>
      )}
    </div>
  );
}
