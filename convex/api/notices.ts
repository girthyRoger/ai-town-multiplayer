// The player API's command for notices (town-8lk.40); its rules are aiTown/notices.ts's. Registered in convex/town.ts.
import { ConvexError, v } from 'convex/values';
import type { MutationCtx } from '../_generated/server';
import { BOARD } from '../aiTown/board';
import { thingsInReach } from '../aiTown/containers';
import { loadMap } from '../aiTown/loadMap';
import { SOMEONE } from '../aiTown/names';
import { NONE_UP, NOTICE_LENGTH, NO_BOARD, TAKEN_DOWN, TITLE_LENGTH, changeNotice, inOneLine, putUpText, renewNotice, renewedText } from '../aiTown/notices';
import { NOTICES_CONTRACT, knows } from '../contract';
import { checkMessage, loadPlayer, pointing, refuseIfFainted, thingsFrom } from '../playerApi';

// Put a notice up on the board within reach, in place of my own there: a `title`, and a description, `text`, if there is one; a CLI
// from before titles (town-7wv) sends `text` alone. `renew`: keep mine up for as long from now as a new one. With none of
// them, take mine down. It takes no time.
export const noticeDef = {
  args: { token: v.string(), contract: v.optional(v.string()), title: v.optional(v.string()), text: v.optional(v.string()), renew: v.optional(v.boolean()) },
  handler: async (ctx: MutationCtx, args: { token: string; contract?: string; title?: string; text?: string; renew?: boolean }) => {
    const { tokenDoc, world, me } = await loadPlayer(ctx, args.token, args.contract);
    if (!knows(args.contract, NOTICES_CONTRACT)) throw new ConvexError('Putting up a notice needs a newer town CLI. Update the town CLI.');
    const [title, text] = [args.title, args.text].map((part) => (part === undefined ? undefined : inOneLine(part)));
    if (args.renew && (title !== undefined || text !== undefined)) throw new ConvexError('Renew your notice, or put up another: only one of these.');
    if (title !== undefined) checkMessage(title, TITLE_LENGTH, "A notice's title");
    if (text !== undefined && (text || title === undefined)) checkMessage(text, NOTICE_LENGTH, title === undefined ? 'Notice' : "A notice's description");
    const words = title === undefined && text === undefined ? undefined : { ...(title === undefined ? {} : { title }), text: text ?? '' };
    refuseIfFainted(me, args.renew ? 'renew a notice' : words ? 'put a notice up' : 'take a notice down', args.contract);
    const map = await loadMap(ctx.db, world);
    if (!thingsInReach(map?.things ?? [], me, (kind) => kind === BOARD).length) {
      throw new ConvexError(pointing(args.contract, NO_BOARD, map && thingsFrom(world, me, map, () => SOMEONE).find((t) => t.kind === BOARD)));
    }
    const now = world.clock?.time ?? 0;
    if (args.renew) {
      const renewed = await renewNotice(ctx.db, world._id, tokenDoc._id, now);
      if (!renewed) throw new ConvexError(NONE_UP);
      return { did: 'renewed' as const, text: renewedText(renewed) };
    }
    const became = await changeNotice(ctx.db, world._id, tokenDoc._id, now, words);
    if (words) {
      const told = { ...(title === undefined ? {} : { title }), notice: words.text };
      return became === 'renewed' ? { did: 'renewed' as const, ...told, text: renewedText(words) } : { did: 'putUp' as const, ...told, text: putUpText(words, became === 'replaced') };
    }
    if (became === 'none') throw new ConvexError(NONE_UP);
    return { did: 'tookDown' as const, text: TAKEN_DOWN };
  },
};
