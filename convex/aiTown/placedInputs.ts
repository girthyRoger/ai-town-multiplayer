import { v } from 'convex/values';
import { townOf } from './command';
import { whyNotThere } from './ground';
import { inputHandler } from './inputHandler';
import { addPlaced, finishPlaced, placedId } from './placed';
import { PUBLIC_HOUSE_ID, runDownState } from './publicHouse';
import { sleepUnderRoof } from './raising';
import { whoValidator } from './soil';
import { mustEmpty, takeDown } from './takeDown';

export const placedInputs = {
  // For a host's tests (convex/testing.ts): something players build stands from now on, or is a place where it is being
  // built (`site`), by the same rule for the ground as theirs; or it is taken down (`gone`).
  setPlaced: inputHandler({
    args: { kind: v.string(), x: v.number(), y: v.number(), owner: v.optional(whoValidator), site: v.optional(v.boolean()), gone: v.optional(v.boolean()) },
    handler: (game, now, { kind, x, y, owner, site, gone }) => {
      const { world, worldMap: map } = game;
      const id = placedId(kind, x, y);
      if (gone) {
        if (!world.placed.has(id)) throw new Error(`Nothing called ${id} is there`);
        const town = townOf(game, now);
        if (mustEmpty(town, id).length) throw new Error(`Something is still in ${id}, which is someone's`);
        game.happened(takeDown(town, id));
        return null;
      }
      const whyNot = whyNotThere({ kind, x, y, owned: !!owner }, { map, soil: world.soil }, world.placed);
      if (whyNot) throw new Error(whyNot);
      addPlaced(world, { kind, x, y, ...(owner ? { owner } : {}), site: { brought: [], done: 0 } });
      if (!site) {
        finishPlaced(world, id);
        sleepUnderRoof(game, id);
      }
      game.rejoin('putUp');
      return null;
    },
  }),
  // For a host (testing:runDownPublicHouse): the public house of a running town is run-down, as a new town's is.
  runDownPublicHouse: inputHandler({
    args: {},
    handler: (game) => {
      const { things } = game.world;
      if (!things.has(PUBLIC_HOUSE_ID)) things.set(PUBLIC_HOUSE_ID, runDownState());
      game.rejoin('opened');
      return null;
    },
  }),
};
