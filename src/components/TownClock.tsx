import { useState } from 'react';
import { Clock, PhaseId, timeOfDay } from '../../convex/aiTown/clock.ts';
import { WarmthState } from '../../convex/aiTown/cold.ts';
import { artUrl } from '../art.ts';
import Thermometer from './Thermometer.tsx';

// The time of day (town-4rn.8), at the top right of the page (`beside`: left of the panel that is open there; on a phone under the title;
// Game.tsx): the art pack's scene dial (a little landscape
// under the sky of that hour) and the word players are told, with no number; and the temperature
// of what the page shows: out in the town, or in the building that is open. The dials are built by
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

export type Temperature = { degrees: number; where: 'outside' | 'inside'; state: WarmthState };

export default function TownClock({ clock, temperature, beside }: { clock: Clock | undefined; temperature: Temperature; beside?: boolean }) {
  // Without the art (the pack is not on this machine) the word alone shows.
  const [art, setArt] = useState(true);
  const time = timeOfDay(clock);
  const dials = DIALS[time.phase] ?? [0];
  const frame = dials[Math.min(dials.length - 1, Math.floor(time.phaseProgress * dials.length))];
  const k = 2;
  return (
    <div
      className={`town-panel absolute top-[68px] sm:top-4 ${beside ? 'right-[440px]' : 'right-3 sm:right-4'} z-10 flex items-center gap-2 px-2 py-1 pointer-events-none`}
      role="status"
      aria-label={`Time of day: ${time.phase}, ${temperature.degrees} °C ${temperature.where}`}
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
      <div className="pr-1">
        <span className="block font-display text-xl sm:text-2xl leading-none tracking-wide capitalize text-brown-100">{time.phase}</span>
        <span className="mt-1.5 flex items-center gap-1.5 whitespace-nowrap font-body text-base leading-none text-white">
          <Thermometer state={temperature.state} scale={2} />
          {temperature.degrees} °C {temperature.where}
        </span>
      </div>
    </div>
  );
}
