// The commands for furniture, declared as command.ts says (town-eno.24): `place` sets what someone carries in its place in their
// building, and `takeUp` takes a placed piece into their arms. The rules are in furnishing.ts. Neither takes any time.
import { v } from 'convex/values';
import { Town, aimedAtOnce, answeredAtOnce, doer, handsOf } from './command';
import { PlacePlan, placeRefusal, planPlace, planTakeUp, takeUpRefusal } from './furnishing';
import { addPlaced, placedId, removePlaced } from './placed';
import { grabRefusal } from './refusals';
import { isStore } from './stores';
import { careFor, setWearCarried, wearCarried } from './upkeep';

/** What a piece is taken up from: all that says whether it can be. */
export const aroundPieces = ({ things, world: { placed, stores, clock, things: states }, players }: Pick<Town, 'things' | 'world' | 'players'>) => ({
  things,
  placed,
  states,
  stores,
  clock,
  sleeperIn: (bed: string) => [...players()].some((p) => p.sleep?.thingId === bed),
  sitters: [...players()],
});

export const furnishingCommands = {
  // `piece`: what they were told they place.
  place: answeredAtOnce({
    args: { playerId: v.string(), piece: v.string() },
    plan: (town, { playerId, piece }): PlacePlan | Extract<ReturnType<typeof handsOf>, { ok: false }> => {
      const hands = handsOf(town, playerId);
      if (!hands.ok) return hands;
      const { who } = hands;
      return who.carrying && who.carrying.kind !== piece ? { ok: false, reason: 'notFurniture', holding: who.carrying } : planPlace(town.world.placed, who);
    },
    apply: (town, { playerId }, { kind, x, y, area }) => {
      const who = town.playerOf(playerId)!;
      setWearCarried(town.world.things, addPlaced(town.world, { kind, x, y, area }).id, who.carrying!);
      delete who.carrying;
      careFor(town.world.placed, area);
      // Whoever stands there is moved aside, by the engine (command.ts).
      town.rejoin('putUp');
    },
    applied: (game, { playerId }, { kind, x, y }) => game.log({ kind: 'furniturePlaced', ...doer(game, playerId), what: kind, thing: placedId(kind, x, y) }),
    refusal: (_, plan) => placeRefusal(plan),
  }),
  takeUp: aimedAtOnce({
    args: { playerId: v.string(), piece: v.string() },
    // A chest is taken up empty.
    stores: (town) => town.things.filter((t) => isStore(t.kind)).map((t) => t.id),
    plan: (town, { playerId, piece }) => {
      const hands = handsOf(town, playerId);
      return hands.ok ? planTakeUp(aroundPieces(town), hands.who, piece) : hands;
    },
    apply: (town, { playerId }, { id, kind, area }) => {
      // What was asked for a night in it, if it is a bed, is forgotten with it.
      const worn = wearCarried(town.world.things, id);
      removePlaced(town.world, id);
      town.playerOf(playerId)!.carrying = { kind, count: 1, ...worn };
      careFor(town.world.placed, area);
      town.rejoin('opened');
    },
    applied: (game, { playerId }, { kind, id }) => game.log({ kind: 'furnitureTakenUp', ...doer(game, playerId), what: kind, thing: id }),
    refusal: ({ piece }, plan) => takeUpRefusal(plan, (noRoom) => grabRefusal(noRoom, piece)),
  }),
};
