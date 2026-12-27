// The player API's command for notices (town-8lk.40); its rules are aiTown/notices.ts's. Registered in convex/town.ts.
import { ConvexError, v } from 'convex/values';
import type { MutationCtx } from '../_generated/server';
import { BOARD } from '../aiTown/board';
import { thingsInReach } from '../aiTown/containers';
import { loadMap } from '../aiTown/loadMap';
import { SOMEONE } from '../aiTown/names';
import { NONE_UP, NOTICE_LENGTH, NO_BOARD, TAKEN_DOWN, changeNotice, inOneLine, putUpText } from '../aiTown/notices';
import { NOTICES_CONTRACT, knows } from '../contract';
import { checkMessage, loadPlayer, pointing, refuseIfFainted, thingsFrom } from '../playerApi';

// Put a notice up on the board within reach, in place of my own there; without `text`, take mine down. It takes no time.
export const noticeDef = {
  args: { token: v.string(), contract: v.optional(v.string()), text: v.optional(v.string()) },
  handler: async (ctx: MutationCtx, args: { token: string; contract?: string; text?: string }) => {
    const { tokenDoc, world, me } = await loadPlayer(ctx, args.token, args.contract);
    if (!knows(args.contract, NOTICES_CONTRACT)) throw new ConvexError('Putting up a notice needs a newer town CLI. Update the town CLI.');
    const text = args.text === undefined ? undefined : inOneLine(args.text);
    if (text !== undefined) checkMessage(text, NOTICE_LENGTH, 'Notice');
    refuseIfFainted(me, text === undefined ? 'take a notice down' : 'put a notice up', args.contract);
    const map = await loadMap(ctx.db, world);
    if (!thingsInReach(map?.things ?? [], me, (kind) => kind === BOARD).length) {
      throw new ConvexError(pointing(args.contract, NO_BOARD, map && thingsFrom(world, me, map, () => SOMEONE).find((t) => t.kind === BOARD)));
    }
    const was = await changeNotice(ctx.db, world._id, tokenDoc._id, world.clock?.time ?? 0, text);
    if (text !== undefined) return { did: 'putUp' as const, notice: text, text: putUpText(text, was) };
    if (!was) throw new ConvexError(NONE_UP);
    return { did: 'tookDown' as const, text: TAKEN_DOWN };
  },
};
