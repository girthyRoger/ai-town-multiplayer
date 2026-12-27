import { v } from 'convex/values';
import { BUILDS, isBuild } from './builds';
import { townOf } from './command';
import { misfitText, misfits } from './ground';
import { inputHandler } from './inputHandler';
import { addPlaced, finishPlaced, placedId } from './placed';
import { whoValidator } from './soil';
import { takeDown } from './takeDown';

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
        game.happened(takeDown(townOf(game, now), id));
        return null;
      }
      if (!isBuild(kind)) throw new Error(`Nobody can build a ${kind}`);
      if (BUILDS[kind].owned && !owner) throw new Error(`A ${kind} is somebody's`);
      const found = misfits(kind, { x, y }, { map, soil: world.soil });
      if (found.length) throw new Error(misfitText(kind, found));
      addPlaced(world, { kind, x, y, ...(owner ? { owner } : {}), site: { brought: [], done: 0 } });
      if (!site) finishPlaced(world, id);
      game.rejoin();
      return null;
    },
  }),
};
