import type { ServerGame } from './serverGame';
import { useRef } from 'react';

// The engine saves about once a second, and up to five apart while the server is busy. The page plays the town a few seconds behind
// what it has been sent, this many ms at most, so that walkers do not stop and then jump whenever a save is late. With 1500 they
// stood still for a quarter of a busy spell on staging (29 Dec 2026); with this and the limits in useHistoricalTime.ts, for hardly any.
export const MAX_SERVER_BUFFER_AGE = 6000;

/**
 * The town as it was at the time being replayed, for all of the page to be drawn from: the walks are played a few seconds late
 * (useHistoricalTime.ts), so what goes with them, such as speech, sleep and work, has to wait for them.
 */
export class Replay {
  // Each saved step not yet played to its end, the earliest first. `until`: the engine's time at the end of it.
  private steps: Array<{ until: number; game: ServerGame }> = [];

  receive(until: number, game: ServerGame) {
    // The town was put back to an earlier time: what is here is of another past.
    if (this.steps.length && this.steps[this.steps.length - 1].until > until) this.steps = [];
    const last = this.steps[this.steps.length - 1];
    // What is saved between steps (a crop, a building) comes with the step already here.
    if (last?.until === until) last.game = game;
    else this.steps.push({ until, game });
    // A page in the background draws nothing for a while, and then goes on from no further back than this.
    while (this.steps.length > 1 && this.steps[0].until < until - MAX_SERVER_BUFFER_AGE) this.steps.shift();
  }

  /** The step that `time` is in: the town at the end of it, with where everyone was all through it. */
  at(time: number | undefined): ServerGame | undefined {
    while (time !== undefined && this.steps.length > 1 && this.steps[0].until < time) this.steps.shift();
    return this.steps[0]?.game;
  }
}

export function useReplay(game: ServerGame | undefined, until: number | undefined, time: number | undefined) {
  const replay = useRef(new Replay());
  if (game && until) replay.current.receive(until, game);
  return replay.current.at(time) ?? game;
}
