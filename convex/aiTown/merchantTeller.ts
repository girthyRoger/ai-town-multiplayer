// The visiting merchant as `look` tells of them (tellers.ts).
import { isPlaying } from './merchant';
import { planBuyTreat } from './merchantCommands';
import { MERCHANT_NAME } from './merchantPlace';
import { standingText } from './merchantWords';
import type { Teller } from './tellers';

export const tellMerchant: Teller = (_, { viewer, merchant, inReach, hands }) => {
  const visit = merchant?.visit;
  if (!visit) return {};
  if (visit.state !== 'selling') return { state: visit.state === 'coming' ? 'on the way in' : 'on the way out', text: `${MERCHANT_NAME}, a visiting merchant.` };
  const state = isPlaying(visit) ? 'playing the flute' : 'selling';
  if (!inReach) return { state, text: `${MERCHANT_NAME}, a visiting merchant. What they sell is told next to them.` };
  const world = { merchant, chapterNow: { state: 'none' as const } } as Parameters<typeof planBuyTreat>[0]['world'];
  return {
    state,
    text: standingText(merchant, viewer.human),
    wares: visit.wares.map(({ kind, price, left, buyers }) => ({ kind, price, left, ...(viewer.human !== undefined && buyers.includes(viewer.human) ? { bought: true as const } : {}) })),
    actions: hands && viewer.human !== undefined ? visit.wares.filter(({ kind }) => planBuyTreat({ world }, viewer, kind).ok).map(({ kind }) => `buy ${kind}`) : [],
  };
};
