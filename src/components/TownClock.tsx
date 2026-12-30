import { useState } from 'react';
import { Clock, PhaseId, timeOfDay } from '../../convex/aiTown/clock.ts';
import { WarmthState } from '../../convex/aiTown/cold.ts';
import { artUrl } from '../art.ts';
import Thermometer from './Thermometer.tsx';

// The time of day (town-4rn.8, town-mcr), at the top right of the page (`beside`: left of the panel that is open there; on a phone it is small, to fit beside the title,
// and the narrowest have no dial; Game.tsx): the art pack's scene dial (a little landscape
// under the sky of that hour) and the word players are told, with no number; and the temperature
// of what the page shows: out in the town, or in the building that is open. The dials are built by
// npm run art into one strip, ui/clock.png, six 32x32 pictures side by side: sunrise, midday, late
// day, nightfall, midnight, before dawn.
const STRIP = '/ai-town/assets/tiny/ui/clock.png';
const FRAME = 32;
const FRAMES = 6;
// Art pixels at the card's scale, --k: 1x on a phone, 2x on wider screens.
const size = (px: number) => `calc(${px} * var(--k))`;

// Which pictures a time of day uses, in order across it: a new time of day, or a different
// picture, is a change to this table only.
const DIALS: Record<PhaseId, number[]> = {
  morning: [0],
  afternoon: [1],
  evening: [2],
  night: [3, 4, 5],
};

export type Temperature = { degrees: number; where: 'outside' | 'inside'; state: WarmthState };

export default function TownClock({ clock, temperature, beside }: { clock: Clock | undefined; temperature: Temperature; beside?: boolean }) {
  // Without the art (the pack is not on this machine) the word alone shows.
  const [art, setArt] = useState(true);
  const time = timeOfDay(clock);
  const dials = DIALS[time.phase] ?? [0];
  const frame = dials[Math.min(dials.length - 1, Math.floor(time.phaseProgress * dials.length))];
  return (
    <div
      className={`town-panel absolute top-3 h-[46px] sm:top-4 sm:h-auto ${beside ? 'right-[440px]' : 'right-3 sm:right-4'} z-10 flex items-center gap-1.5 px-1.5 sm:gap-2 sm:px-2 sm:py-1 [--k:1px] sm:[--k:2px] pointer-events-none`}
      role="status"
      aria-label={`Time of day: ${time.phase}, ${temperature.degrees} °C ${temperature.where}`}
    >
      {art && (
        <div className="overflow-hidden shrink-0 max-[349px]:hidden" style={{ width: size(FRAME), height: size(FRAME) }}>
          <img
            src={artUrl(STRIP)}
            alt=""
            onError={() => setArt(false)}
            style={{
              imageRendering: 'pixelated',
              width: size(FRAME * FRAMES),
              height: size(FRAME),
              maxWidth: 'none',
              marginLeft: size(-frame * FRAME),
            }}
          />
        </div>
      )}
      <div className="sm:pr-1">
        <span className="block font-display text-base sm:text-2xl leading-none tracking-wide capitalize text-brown-100">{time.phase}</span>
        <span className="mt-0.5 sm:mt-1.5 flex items-center gap-1.5 whitespace-nowrap font-body text-base leading-none text-white">
          <Thermometer state={temperature.state} scale={2} />
          <span>
            {temperature.degrees} °C<span className="hidden sm:inline"> {temperature.where}</span>
          </span>
        </span>
      </div>
    </div>
  );
}
