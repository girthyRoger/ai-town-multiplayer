// The visiting merchant as `look` tells of them (tellers.ts).
import { isPlaying } from './merchant';
import { planBuyTreat } from './merchantCommands';
import { MERCHANT_NAME } from './merchantPlace';
import { knowsStack } from './stacks';
import { standingText } from './merchantWords';
import { isStaple } from './treats';
import type { Teller } from './tellers';

export const tellMerchant: Teller = (_, { viewer, merchant, inReach, hands, contract }) => {
  const visit = merchant?.visit;
  if (!visit) return {};
  if (visit.state !== 'selling') return { state: visit.state === 'coming' ? 'on the way in' : 'on the way out', text: `${MERCHANT_NAME}, a visiting merchant.` };
  const state = isPlaying(visit) ? 'playing the flute' : 'selling';
  if (!inReach) return { state, text: `${MERCHANT_NAME}, a visiting merchant. What they sell is told next to them.` };
  // A CLI from before there was salt is told of none.
  const wares = visit.wares.filter(({ kind }) => knowsStack(contract, kind));
  const world = { merchant, chapterNow: { state: 'none' as const } } as Parameters<typeof planBuyTreat>[0]['world'];
  return {
    state,
    text: standingText({ ...merchant, visit: { ...visit, wares } }, viewer.human),
    wares: wares.map(({ kind, price, left, buyers }) => ({ kind, price, left, ...(isStaple(kind) ? { each: true as const } : {}), ...(viewer.human !== undefined && buyers.includes(viewer.human) ? { bought: true as const } : {}) })),
    actions: hands && viewer.human !== undefined ? wares.filter(({ kind }) => planBuyTreat({ world }, viewer, kind).ok).map(({ kind }) => `buy ${kind}`) : [],
  };
};
