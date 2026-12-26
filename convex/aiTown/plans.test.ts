// The shape every plan has (town-gko.1): what would happen, or a refusal with a named reason; and only a
// plan that is ok can be applied, which the type checker sees to.
import { applySell, planSell } from './buyers';
import { applyFill, applyPut, planFill, planPut } from './containers';
import { applyDeposit, applyWithdraw, planDeposit, planWithdraw } from './stores';
import { Offer, applyTrade, endOf, planTrade } from './trades';

const at = (x: number, y = 5) => ({ position: { x, y } });

test('a refused plan says why by name, and can not be applied', () => {
  const who = at(5);
  const offer: Offer = { id: 'o', from: 'p:1', to: 'p:2', give: [{ what: 'coins', count: 1, when: 'now' }], want: [], at: 0, left: 1 };
  const today = { day: 1, purchases: [] };
  const plans = {
    sell: planSell([], today, who),
    deposit: planDeposit([], new Map(), who),
    withdraw: planWithdraw([], new Map(), who, 'wheat'),
    put: planPut([], new Map(), who),
    fill: planFill(new Map(), who, undefined),
    trade: planTrade(offer, who, who),
  };
  expect(plans).toMatchObject({
    sell: { ok: false, reason: 'none' },
    deposit: { ok: false, reason: 'noStore' },
    withdraw: { ok: false, reason: 'noStore' },
    put: { ok: false, reason: 'empty' },
    fill: { ok: false, reason: 'none' },
    trade: { ok: false, reason: 'lacks', who: 'from' },
  });
  // Never run: it is here for the type checker, which fails if one of these is allowed.
  const _refused = () => {
    // @ts-expect-error a plan that may be refused
    applySell(today, who, plans.sell);
    // @ts-expect-error a plan that may be refused
    applyDeposit(new Map(), who, plans.deposit);
    // @ts-expect-error a plan that may be refused
    applyWithdraw(new Map(), who, plans.withdraw);
    // @ts-expect-error a plan that may be refused
    applyPut(new Map(), who, plans.put);
    // @ts-expect-error a plan that may be refused
    applyFill(new Map(), who, plans.fill);
    // @ts-expect-error a plan that may be refused
    applyTrade(new Map(), who, who, plans.trade);
  };
});

test('how an offer ended is made from the plan: each reason, and who or what it is about', () => {
  const offer: Offer = { id: 'o', from: 'p:1', to: 'p:2', give: [{ what: 'wheat', count: 2, when: 'now' }], want: [{ what: 'coins', count: 1, when: 'now' }], at: 0, left: 1 };
  const [give, want] = [offer.give[0], offer.want[0]];
  const from = { ...at(5), carrying: { kind: 'wheat', count: 2 } };
  const to = { ...at(6), coins: 1 };
  const end = (a?: Parameters<typeof planTrade>[1], b?: Parameters<typeof planTrade>[2]) => endOf(offer, planTrade(offer, a, b));
  expect(end(from, to)).toEqual({ how: 'accepted' });
  expect(end(undefined, to)).toEqual({ how: 'left', by: 'p:1' });
  expect(end(from, undefined)).toEqual({ how: 'left', by: 'p:2' });
  expect(end({ ...from, sleep: {} }, to)).toEqual({ how: 'asleep', by: 'p:1' });
  expect(end(from, { ...to, hunger: { faintedFor: 1 } })).toEqual({ how: 'fainted', by: 'p:2' });
  expect(end(from, { ...to, ...at(8) })).toEqual({ how: 'apart' });
  expect(end(at(5), to)).toEqual({ how: 'failed', failure: { who: 'from', why: 'lacks', item: give } });
  expect(end(from, at(6))).toEqual({ how: 'failed', failure: { who: 'to', why: 'lacks', item: want } });
  // No character, so no store to put it in.
  expect(end(from, { ...to, carrying: { kind: 'flour', count: 3 } })).toEqual({ how: 'failed', failure: { who: 'to', why: 'noRoom', item: give } });
});
