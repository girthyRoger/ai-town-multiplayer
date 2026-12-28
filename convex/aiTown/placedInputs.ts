import { v } from 'convex/values';
import { townOf } from './command';
import { whyNotThere } from './ground';
import { inputHandler } from './inputHandler';
import { playerName } from './names';
import { addPlaced, finishPlaced, placedId } from './placed';
import { PUBLIC_HOUSE_ID, boardedState, whyNotBoarded } from './publicHouse';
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
      const whyNot = whyNotThere({ kind, x, y, owned: !!owner }, { map, soil: world.soil });
      if (whyNot) throw new Error(whyNot);
      addPlaced(world, { kind, x, y, ...(owner ? { owner } : {}), site: { brought: [], done: 0 } });
      if (!site) finishPlaced(world, id);
      game.rejoin('putUp');
      return null;
    },
  }),
  // For a host (testing:boardUp): the public house of a running town is boarded up, as a new town's is. What is in it stays as it is.
  boardUp: inputHandler({
    args: {},
    handler: (game) => {
      const { things, players } = game.world;
      // Whoever has gone in since the host asked.
      const why = whyNotBoarded(things, players.values(), (id) => playerName(game.playerDescriptions, id));
      if (why) throw new Error(why);
      things.set(PUBLIC_HOUSE_ID, boardedState());
      game.rejoin('opened');
      return null;
    },
  }),
};
