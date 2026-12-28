// The commands that move goods between a player's arms, the ground and what holds something, declared as
// command.ts says (town-gko.2): grab, drop and put (town-ryd.1, town-ryd.4, town-ryd.6). The rules are in
// stacks.ts and containers.ts. They take no time, and end nothing the player is doing. The player API refuses
// first, with the reason; the engine's refusal covers what changed in between.

import { readerIn } from './bookOf';
import { v } from 'convex/values';
import type { Actor } from './actor';
import { Town, aimedAtOnce, answeredAtOnce, doer, handsOf } from './command';
import { FillPlan, TakeBackPlan, applyFill, applyPut, applyTakeBack, heldIn, planFill, planPut, planTakeBack, staysTheirs, waterSource } from './containers';
import { hasFire } from './fires';
import { mayEmpty } from './homes';
import { parseGameId } from './ids';
import { notePut } from './putBy';
import { dropRefusal, fillRefusal, grabRefusal, putRefusal, takeBackRefusal } from './refusals';
import { feesDue } from './rents';
import { GrabPlan, WATER, WOOD, applyDrop, applyGrab, planDrop, planGrab } from './stacks';
import { usePlaced } from './upkeep';
import { waterInReach } from './water';

/** Where a player would fill their buckets (town-ryd.4). */
const waterFor = ({ things, world, map }: Town, who: Actor) => waterSource(things, world.things, who, map && waterInReach(map, who));

export const goodsCommands = {
  // From the stack within reach, or, with `kind` water, into the buckets; or, with `from`, what they put into that thing back out of it, or, of a thing of theirs, what anyone did.
  grab: answeredAtOnce({
    args: { playerId: v.string(), kind: v.optional(v.string()), count: v.optional(v.number()), from: v.optional(v.string()) },
    plan: (town, { playerId, kind, count, from }) => {
      const hands = handsOf(town, playerId);
      if (!hands.ok) return hands;
      if (kind && from) return planTakeBack(town.things.filter((t) => t.id === from), town.world.things, town.world.putBy, hands.who, kind, count, (t) => mayEmpty(town.world.placed, t, hands.who));
      if (kind === WATER) return planFill(town.world.things, hands.who, waterFor(town, hands.who), count);
      return planGrab(town.world.stacks.values(), hands.who, kind, count);
    },
    apply: ({ world, playerOf }, { playerId }, plan) => {
      if ('from' in plan) {
        applyTakeBack(world.things, world.putBy, playerOf(playerId)!, plan);
        usePlaced(world, plan.from.id);
      }
      else if ('source' in plan) applyFill(world.things, playerOf(playerId)!, plan);
      else applyGrab(world.stacks, playerOf(playerId)!, plan);
    },
    applied: (game, { playerId }, plan) => {
      if ('stack' in plan) game.world.players.get(parseGameId('players', playerId))!.logPickedUp(game, plan.stack, plan.taken);
    },
    error: ({ kind }, { reason }) =>
      kind === WATER && (reason === 'none' || reason === 'otherKind' || reason === 'full') ? `Can't grab water: ${reason}` : undefined,
    refusal: ({ kind, from }, plan) =>
      from ? takeBackRefusal(plan as TakeBackPlan & { ok: false }) : kind === WATER ? fillRefusal(plan as FillPlan & { ok: false }) : grabRefusal(plan as GrabPlan & { ok: false }, kind),
  }),
  // Onto the tile they stand on. `tool`: that one, off the belt (town-p59.6), and not what the arms hold.
  drop: answeredAtOnce({
    args: { playerId: v.string(), count: v.optional(v.number()), tool: v.optional(v.string()) },
    plan: (town, { playerId, count, tool }) => {
      const hands = handsOf(town, playerId);
      return hands.ok ? planDrop(town.world.stacks, hands.who, count, tool) : hands;
    },
    apply: ({ world, playerOf }, { playerId }, plan) => applyDrop(world.stacks, playerOf(playerId)!, plan),
    applied: (game, { playerId }, { id, put, onTile: { kind, count }, spilled }) => {
      // Water tipped out is nobody's.
      if (spilled) return;
      const by = doer(game, playerId);
      notePut(game.world.putBy, id, kind, count - put, [{ character: by.character, count: put }]);
      game.log({ kind: 'putDown', ...by, what: kind, count: put });
    },
    refusal: ({ playerId }, plan, town) => dropRefusal(plan, town.playerOf(playerId) ?? {}),
  }),
  // Into a barrel, an oven, a fire or a building site within reach.
  put: aimedAtOnce({
    args: { playerId: v.string(), into: v.string(), count: v.optional(v.number()) },
    plan: (town, { playerId, into, count }) => {
      const hands = handsOf(town, playerId);
      return hands.ok ? planPut(town.things, town.world.things, hands.who, into, count, undefined, town.world.placed, feesDue(town.world, hands.who.human)) : hands;
    },
    apply: ({ world, playerOf }, { playerId }, plan) => {
      const { thing, kind, put } = plan;
      const who = playerOf(playerId)!;
      // Water is noted too, for the log of what is baked of it.
      if (staysTheirs(thing.kind, kind) || (kind === WATER && hasFire(thing.kind))) {
        notePut(world.putBy, thing.id, kind, heldIn(world.things, thing.id, kind), [{ character: who.human, count: put }]);
      }
      applyPut(world.things, who, plan, world.placed);
      usePlaced(world, thing.id);
    },
    applied: (game, { playerId }, { thing, kind, put }) => {
      if (kind === WOOD && hasFire(thing.kind)) game.log({ kind: 'woodPut', ...doer(game, playerId), thing: thing.kind, count: put });
    },
    refusal: ({ playerId, into }, plan, town) => putRefusal(plan, into, undefined, undefined, readerIn(town.world.things, town.playerOf(playerId))),
  }),
};
