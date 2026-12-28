// Work on a whole field, cell after cell (town-8lk.11, town-8lk.12): each kind of it is a row of FIELD_WORK. They work the
// field they began at, wherever its cells are; walking from one to the next is the engine's (`Player.tickField`).
//
// The rules here work on plain data, as in stacks.ts, so the engine and the player API (which
// answers before the engine has applied the command) decide in the same way.

import type { Actor } from './actor';
import { toolFor } from './belt';
import type { Farming } from './farming';
import { Field, Soil, isOwn, nearestTo, soilInReach, yieldOf } from './fields';
import { Cell, Owner, Plot, Who, cropOf, isBare, plotId, reap, sow, thirst, water } from './soil';
import { Carrying, WATER, stackLimit } from './stacks';
import type { MayWork } from './permissions';
import { TOOLS, Job as ToolJob } from './tools';
import { timed } from './workSpeed';

// Placeholders for the playtest to tune (town-ryd.9).
/** Game time to sow, and to reap, one cell. */
export const SOW_MS = 5_000;
export const REAP_MS = 2_000;
/** Game time to water one cell, and how many cells a bucket waters. */
export const WATER_MS = 60_000;
export const BUCKET_WATERS = 5;

/** How many cells someone waters with one: a watering can on their belt makes it go further (tools.ts). */
export const bucketWaters = (who: Actor) => TOOLS[toolFor(who, 'watering')?.kind ?? '']?.holds ?? BUCKET_WATERS;

export type FieldDoing = Farming['doing'];
// What is being done, as far as it says which cells are to be done. `crop`: the one sown or reaped; absent: any.
type Job = Pick<Farming, 'doing' | 'at' | 'passed' | 'crop'>;
type FieldWork = {
  /** Game time one cell takes. */
  ms: number;
  /** What a tool on the belt that makes it faster is for; absent: there is none. */
  tool?: ToolJob;
  /** Whether only the field's owner may, and whom they allowed to (permissions.ts). */
  own: boolean;
  /** Whether a cell is one to do, and which first: the lowest, and of those alike the nearest. */
  wants: (cell: Cell, crop?: string) => number | undefined;
  /** Why they can't do the next cell. */
  stops: (who: Actor, work: Farming, soil: Soil, plot: Plot) => 'empty' | 'armsFull' | undefined;
  /** One cell is done. `by`: who they are. */
  done: (who: Actor, work: Farming, soil: Soil, plot: Plot, by: Who) => void;
};
export const FIELD_WORK: Record<FieldDoing, FieldWork> = {
  planting: {
    ms: SOW_MS,
    own: true,
    wants: (cell) => (isBare(cell) ? 0 : undefined),
    stops: (who) => (who.carrying ? 'armsFull' : undefined),
    done: (_who, { crop }, _soil, plot) => {
      plot.cell = sow(crop!);
    },
  },
  // Into their arms; a cell is reaped whole or not at all.
  harvesting: {
    ms: REAP_MS,
    own: true,
    wants: (cell, crop) => (cell.is === 'ripe' && (!crop || crop === cell.crop) ? 0 : undefined),
    stops: (who, { crop }, soil, plot) => (roomFor(who, crop!, yieldOf(soil, plot)) ? undefined : 'armsFull'),
    done: (who, work, soil, plot) => {
      const gives = yieldOf(soil, plot);
      who.carrying = { kind: work.crop!, count: (who.carrying?.count ?? 0) + gives };
      work.gained = (work.gained ?? 0) + gives;
      plot.cell = reap();
    },
  },
  // A bucket is taken from their arms as its first cell is watered, and what is left in it goes with the work.
  watering: {
    ms: WATER_MS,
    tool: 'watering',
    own: false,
    wants: thirst,
    stops: (who, { bucket }) => (bucket || who.carrying?.kind === WATER ? undefined : 'empty'),
    done: (who, work, _soil, plot, by) => {
      if (!work.bucket) {
        const { count } = who.carrying!;
        if (count > 1) who.carrying = { ...who.carrying!, count: count - 1 };
        else delete who.carrying;
      }
      work.bucket = (work.bucket || bucketWaters(who)) - 1;
      plot.cell = water(plot.cell, by);
    },
  },
};

const roomFor = ({ carrying }: Actor, kind: string, count: number) =>
  !carrying || (carrying.kind === kind && carrying.count + count <= stackLimit(kind));

/** Work on a field as it begins, in the engine and in the player API's replay, at the cell `at`. */
export const beginField = (doing: FieldDoing, { x, y }: { x: number; y: number }, how: Parameters<typeof timed>[1], crop?: string): Farming => ({
  doing,
  at: { x, y },
  ...(crop ? { crop } : {}),
  done: 0,
  ...timed(FIELD_WORK[doing].ms, how),
});

/** The cells that others are at, or on their way to, with the same work. */
type Others = Iterable<{ farming?: Farming }>;

/** The cell of a field to do next: the one they are at or on the way to while it is still to be done, and else the first that nobody else is at. */
export function nextCell(field: Field, who: Actor, { doing, at, passed = [], crop }: Job, others: Others = []): Plot | undefined {
  const rankOf = (plot: Plot) => (passed.includes(plot.id) ? undefined : FIELD_WORK[doing].wants(plot.cell, crop));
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

const ownOnly = (who: Actor): MayWork => (soil) => isOwn(soil, who);
/** Those of them that someone may do this work on. `may`: which soil they may work as its owner does; absent: their own. */
const fieldsFor = (soil: Soil, who: Actor, doing: FieldDoing, may = ownOnly(who)) => fieldsInReach(soil, who).filter((f) => !FIELD_WORK[doing].own || may(f));

/** The field someone is at work on: that of the cell they were last at, or, if that is grass now, the nearest in reach. */
export function fieldOfWork(soil: Soil, who: Actor, { doing, at }: Job, may = ownOnly(who)): Field | undefined {
  const field = at && soil.fieldOf(plotId(at.x, at.y));
  return field && (!FIELD_WORK[doing].own || may(field)) ? field : fieldsFor(soil, who, doing, may)[0];
}

/**
 * The cell someone is at, of a field whose owner has taken back that they may work it (town-g8u.20); undefined: they still may.
 * `cell`: the one to finish, if they had come to it; after it their work is over.
 */
export function barredAt(soil: Soil, { doing, at, crop }: Job, may: MayWork): { cell?: Plot } | undefined {
  const plot = at && soil.get(plotId(at.x, at.y));
  if (!plot?.owner || !FIELD_WORK[doing].own || may(plot)) return undefined;
  return FIELD_WORK[doing].wants(plot.cell, crop) === undefined ? {} : { cell: plot };
}

/** Where to begin: the cell, its field, and the other fields in reach that they could have begun this on, nearest first. */
type Start = { plot: Plot; field: Field; otherFields: Field[] };
/** Of the fields in reach that someone may do this on, the nearest with a cell for it. */
function firstCell(soil: Soil, who: Actor, job: Job, may?: MayWork, others?: Others): Start | undefined {
  const [first, ...rest] = fieldsFor(soil, who, job.doing, may).flatMap((field) => {
    const plot = nextCell(field, who, job, others);
    return plot ? [{ plot, field }] : [];
  });
  return first && { ...first, otherFields: rest.map(({ field }) => field) };
}

/** Whose the soil in reach is, when none of it is theirs to work and some is another's. */
function notTheirs(soil: Soil, who: Actor, may: MayWork): Owner | undefined {
  const reach = soilInReach(soil, who);
  return reach.some(may) ? undefined : reach.find((p) => p.owner)?.owner;
}

export type SowPlan =
  | ({ ok: true } & Start)
  // Why not: something in the arms; the soil in reach is another's; no field of theirs in reach has a bare cell.
  | { ok: false; reason: 'armsFull'; holding: Carrying }
  | { ok: false; reason: 'notYours'; owner: Owner }
  | { ok: false; reason: 'none' };

/** The field to plant, and the cell of it to begin with. */
export function planSow(soil: Soil, who: Actor, may = ownOnly(who)): SowPlan {
  const owner = notTheirs(soil, who, may);
  if (owner) return { ok: false, reason: 'notYours', owner };
  if (who.carrying) return { ok: false, reason: 'armsFull', holding: who.carrying };
  const first = firstCell(soil, who, { doing: 'planting' }, may);
  return first ? { ok: true, ...first } : { ok: false, reason: 'none' };
}

export type ReapPlan =
  | ({ ok: true; crop: string } & Start)
  // Why not: the soil in reach is another's; nothing ripe in a field of theirs in reach; the arms hold another kind;
  // there is no room in them at all, or not for all that the next cell gives.
  | { ok: false; reason: 'notYours'; owner: Owner }
  | { ok: false; reason: 'none' }
  | { ok: false; reason: 'otherKind' | 'full' | 'noRoom'; holding: Carrying };

/** The field to reap, the cell of it to begin with, and the crop: what the arms hold, or else the nearest that is ripe. */
export function planReap(soil: Soil, who: Actor, may = ownOnly(who)): ReapPlan {
  const owner = notTheirs(soil, who, may);
  if (owner) return { ok: false, reason: 'notYours', owner };
  const { carrying: holding } = who;
  const any = firstCell(soil, who, { doing: 'harvesting' }, may);
  if (!any) return { ok: false, reason: 'none' };
  const first = holding ? firstCell(soil, who, { doing: 'harvesting', crop: holding.kind }, may) : any;
  if (!first) return { ok: false, reason: 'otherKind', holding: holding! };
  const crop = cropOf(first.plot.cell)!;
  if (holding && holding.count >= stackLimit(crop)) return { ok: false, reason: 'full', holding };
  if (holding && !roomFor(who, crop, yieldOf(soil, first.plot))) return { ok: false, reason: 'noRoom', holding };
  return { ok: true, ...first, crop };
}

export type WaterPlan =
  | ({ ok: true } & Start)
  // Why not: no field in reach; no water in the arms; nothing in the field needs any, or others are at every cell that does.
  | { ok: false; reason: 'noField' }
  | { ok: false; reason: 'noWater'; holding?: Carrying }
  | { ok: false; reason: 'none' | 'taken'; field: Field };

/** The field to water, anybody's, and the cell of it to begin with. */
export function planWater(soil: Soil, who: Actor, others: Others): WaterPlan {
  const fields = fieldsInReach(soil, who);
  if (!fields.length) return { ok: false, reason: 'noField' };
  if (who.carrying?.kind !== WATER) return { ok: false, reason: 'noWater', ...(who.carrying ? { holding: who.carrying } : {}) };
  const first = firstCell(soil, who, { doing: 'watering' }, undefined, others);
  if (first) return { ok: true, ...first };
  const taken = fields.find((f) => nextCell(f, who, { doing: 'watering' }));
  return { ok: false, reason: taken ? 'taken' : 'none', field: taken ?? fields[0] };
}
