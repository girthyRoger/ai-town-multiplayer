import { useState } from 'react';
import { Clock, PhaseId, timeOfDay } from '../../convex/aiTown/clock.ts';
import { artUrl } from '../art.ts';

// The time of day (town-4rn.8), at the top right of the page (hidden while a character is
// selected: Game.tsx): the art pack's scene dial (a little landscape
// under the sky of that hour) and the word players are told. No numbers. The dials are built by
// npm run art into one strip, ui/clock.png, six 32x32 pictures side by side: sunrise, midday, late
// day, nightfall, midnight, before dawn.
const STRIP = '/ai-town/assets/tiny/ui/clock.png';
const FRAME = 32;
const FRAMES = 6;

// Which pictures a time of day uses, in order across it: a new time of day, or a different
// picture, is a change to this table only.
const DIALS: Record<PhaseId, number[]> = {
  morning: [0],
  afternoon: [1],
  evening: [2],
  night: [3, 4, 5],
};

export default function TownClock({ clock }: { clock: Clock | undefined }) {
  // Without the art (the pack is not on this machine) the word alone shows.
  const [art, setArt] = useState(true);
  const time = timeOfDay(clock);
  const dials = DIALS[time.phase] ?? [0];
  const frame = dials[Math.min(dials.length - 1, Math.floor(time.phaseProgress * dials.length))];
  const k = 2;
  return (
    <div
      className="town-panel absolute right-3 top-3 sm:right-4 sm:top-4 z-10 flex items-center gap-2 px-2 py-1 pointer-events-none"
      role="status"
      aria-label={`Time of day: ${time.phase}`}
    >
      {art && (
        <div className="overflow-hidden shrink-0" style={{ width: FRAME * k, height: FRAME * k }}>
          <img
            src={artUrl(STRIP)}
            alt=""
            onError={() => setArt(false)}
            style={{
              imageRendering: 'pixelated',
              width: FRAME * FRAMES * k,
              height: FRAME * k,
              maxWidth: 'none',
              marginLeft: -frame * FRAME * k,
            }}
          />
        </div>
      )}
      <span className="font-display text-xl sm:text-2xl leading-none tracking-wide capitalize text-brown-100 pr-1">
        {time.phase}
      </span>
    </div>
  );
}
