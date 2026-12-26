// Work on a whole field, cell after cell (town-8lk.11, town-8lk.12): each kind of it is a row of FIELD_WORK. They work the
// field they began at, wherever its cells are; walking from one to the next is the engine's (`Player.tickField`).
//
// The rules here work on plain data, as in stacks.ts, so the engine and the player API (which
// answers before the engine has applied the command) decide in the same way.

import type { Actor } from './actor';
import type { Farming } from './farming';
import { Field, Soil, nearestTo, soilInReach } from './fields';
import { Cell, Plot, Who, plotId, thirst, water } from './soil';
import { Carrying, WATER } from './stacks';

// Placeholders for the playtest to tune (town-ryd.9).
/** Game time to water one cell, and how many cells a bucket waters. */
export const WATER_MS = 60_000;
export const BUCKET_WATERS = 5;

type Doing = 'watering';
type FieldWork = {
  /** Game time one cell takes. */
  ms: number;
  /** Whether a cell is one to do, and which first: the lowest, and of those alike the nearest. */
  wants: (cell: Cell) => number | undefined;
  /** Why they can't do another cell. */
  stops: (who: Actor, work: Farming) => 'empty' | undefined;
  /** One cell is done. `by`: who they are. */
  done: (plot: Plot, who: Actor, work: Farming, by: Who) => void;
};
export const FIELD_WORK: Record<Doing, FieldWork> = {
  // A bucket is taken from their arms as its first cell is watered, and what is left in it goes with the work.
  watering: {
    ms: WATER_MS,
    wants: thirst,
    stops: (who, { bucket }) => (bucket || who.carrying?.kind === WATER ? undefined : 'empty'),
    done: (plot, who, work, by) => {
      if (!work.bucket) {
        const { count } = who.carrying!;
        if (count > 1) who.carrying = { ...who.carrying!, count: count - 1 };
        else delete who.carrying;
      }
      work.bucket = (work.bucket || BUCKET_WATERS) - 1;
      plot.cell = water(plot.cell, by);
    },
  },
};

/** The cells that others are at, or on their way to, with the same work. */
type Others = Iterable<{ farming?: Farming }>;

/** The cell of a field to do next: the one they are at or on the way to while it is still to be done, and else the first that nobody else is at. */
export function nextCell(field: Field, who: Actor, { doing, at, passed = [] }: Pick<Farming, 'at' | 'passed'> & { doing: Doing }, others: Others): Plot | undefined {
  const rankOf = (plot: Plot) => (passed.includes(plot.id) ? undefined : FIELD_WORK[doing].wants(plot.cell));
  const mine = at && field.plots.find((plot) => plot.x === at.x && plot.y === at.y);
  if (mine && rankOf(mine) !== undefined) return mine;
  const open = field.plots.flatMap((plot) => {
    const rank = rankOf(plot);
    return rank === undefined ? [] : [{ plot, rank }];
  });
  const taken = new Set([...others].flatMap(({ farming }) => (farming?.doing === doing && farming.at ? [plotId(farming.at.x, farming.at.y)] : [])));
  const nearest = nearestTo(who.position);
  return open.filter(({ plot }) => !taken.has(plot.id)).sort((a, b) => a.rank - b.rank || nearest(a.plot, b.plot))[0]?.plot;
}

/** The fields in reach of someone, nearest first. */
export const fieldsInReach = (soil: Soil, who: Actor): Field[] => [...new Set(soilInReach(soil, who).map((p) => soil.fieldOf(p.id)!))];

/** The field someone is at work on: that of the cell they were last at, or, if that is grass now, the nearest in reach. */
export const fieldOfWork = (soil: Soil, who: Actor, { at }: Farming): Field | undefined =>
  (at && soil.fieldOf(plotId(at.x, at.y))) ?? fieldsInReach(soil, who)[0];

export type WaterPlan =
  | { ok: true; plot: Plot; field: Field }
  // Why not: no field in reach; no water in the arms; nothing in the field needs any.
  | { ok: false; reason: 'noField' }
  | { ok: false; reason: 'noWater'; holding?: Carrying }
  | { ok: false; reason: 'none'; field: Field };

/** The field to water, anybody's, and the cell of it to begin with. */
export function planWater(soil: Soil, who: Actor, others: Others): WaterPlan {
  const fields = fieldsInReach(soil, who);
  if (!fields.length) return { ok: false, reason: 'noField' };
  if (who.carrying?.kind !== WATER) return { ok: false, reason: 'noWater', ...(who.carrying ? { holding: who.carrying } : {}) };
  for (const field of fields) {
    const plot = nextCell(field, who, { doing: 'watering' }, others);
    if (plot) return { ok: true, plot, field };
  }
  return { ok: false, reason: 'none', field: fields[0] };
}
