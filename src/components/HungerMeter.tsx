// The hunger meter (town-f51): the pack's bar with an icon socket, its green fill as long as the
// character is fed, and our casserole in the socket. No numbers. The pieces are built by npm run art
// (data/art/manifest.json, "ui"); the pixels are scaled by whole numbers so they stay crisp.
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

export default function HungerMeter({ value, scale }: { value: number; scale: number }) {
  const k = scale;
  const filled = Math.round((Math.max(0, Math.min(100, value)) / 100) * TRACK.w);
  return (
    <div
      className="relative shrink-0"
      style={{ width: FRAME.w * k, height: (FRAME.h + TOP) * k }}
      role="meter"
      aria-label="Hunger"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(value)}
      title={value <= 0 ? 'Fainted' : undefined}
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
      <img
        src={`${UI}/meter-icon.png`}
        alt=""
        className="absolute"
        style={{ ...pixelated, left: ICON.x * k, top: 0, width: ICON.w * k, height: ICON.h * k }}
      />
    </div>
  );
}
