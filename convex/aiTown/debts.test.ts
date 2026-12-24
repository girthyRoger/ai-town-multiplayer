// What the database and the queue take of debts (epic town-g8u): it checks each write and each input against
// their validators, which the tests elsewhere, on plain data, do not.
import { boardFields, boardWritingValidator } from './board';
import { DAY_MS } from './clock';
import { coinsTown } from './coinsTown.forTests';
import { inputs } from './inputs';
import { endedOfferValidator } from './trades';
import { serializedWorld } from './world';

/** Where a value is not what a validator takes, as Convex checks it: undefined is a field that is not there. */
function wrong(validator: any, value: any, at = ''): string[] {
  switch (validator.kind) {
    case 'any':
      return [];
    case 'union': {
      const tries = validator.members.map((m: any) => wrong(m, value, at));
      return tries.some((t: string[]) => !t.length) ? [] : [`${at}: none of the union`, ...tries.flat()];
    }
    case 'literal':
      return value === validator.value ? [] : [`${at}: ${JSON.stringify(value)}`];
    case 'array':
      return Array.isArray(value) ? value.flatMap((v, i) => wrong(validator.element, v, `${at}[${i}]`)) : [`${at}: no array`];
    case 'object':
      return typeof value === 'object' && value ? wrongFields(validator.fields, value, at) : [`${at}: no object`];
    case 'float64':
      return typeof value === 'number' ? [] : [`${at}: no number`];
    case 'boolean':
    case 'string':
      return typeof value === validator.kind ? [] : [`${at}: no ${validator.kind}`];
    case 'id':
      return typeof value === 'string' ? [] : [`${at}: no id`];
    default:
      return [`${at}: a ${validator.kind}, which this test does not know`];
  }
}
function wrongFields(fields: Record<string, any>, value: any, at = ''): string[] {
  const extra = Object.keys(value).filter((k) => value[k] !== undefined && !Object.hasOwn(fields, k)).map((k) => `${at}.${k}: not in the validator`);
  return [
    ...extra,
    ...Object.entries(fields).flatMap(([k, field]) => (value[k] === undefined ? (field.isOptional === 'optional' ? [] : [`${at}.${k}: missing`]) : wrong(field, value[k], `${at}.${k}`))),
  ];
}

const PLAYERS = [
  { id: 'p:1', coins: 1 },
  { id: 'p:2', carrying: { kind: 'flour', count: 20 }, coins: 30 },
];
const CHAPTER = { id: 5, firstDay: 1, days: 168 };

test('all that is saved of debts, of what is kept and of the board passes the validators; so does every input sent', () => {
  const t = coinsTown(PLAYERS, { names: { 'p:1': 'Rosa', 'p:2': 'Bo' }, things: [{ id: 'board:1', kind: 'board', cells: [[11, 6]] }], world: { chapter: CHAPTER } });
  const seen = new Set<string>();
  const saved = () => {
    const { world, board, trades = [] } = t.game.takeDiff();
    expect(wrongFields(serializedWorld, world, 'world')).toEqual([]);
    if (board) expect(wrong(boardWritingValidator, board, 'board')).toEqual([]);
    if (board?.debts) expect(wrong(boardFields.debts, board.debts, 'boards.debts')).toEqual([]);
    for (const trade of trades) expect(wrong(endedOfferValidator, trade, 'trade')).toEqual([]);
    for (const d of world.debts ?? []) seen.add(d.state);
    for (const k of world.kept ?? []) for (const field of Object.keys(k)) seen.add(field);
    for (const n of (world.kept ?? []).flatMap((k) => k.news ?? [])) seen.add(`told ${n.news}`);
  };
  const send = (name: keyof typeof inputs, args: any, answer = 'done') => {
    expect(wrongFields(inputs[name].args, args, name)).toEqual([]);
    expect(t.attempt(name, args)).toBe(answer);
    saved();
  };
  const pay = (debt: number, count: number, what: string, answer?: string) =>
    send('pay', { playerId: 'p:2', character: 'human p:2', chapter: 5, debt, count, told: { to: 'Rosa', what, left: 0, state: 'paid', through: true } }, answer);
  const owe = (count: number, what: string, by: number) => {
    send('offerTrade', { playerId: 'p:1', to: 'p:2', offer: 'o', give: [], want: [{ what, count, when: { by } }], at: 1 });
    send('answerTrade', { playerId: 'p:2', offer: 'o', what: 'accept', done: true });
  };
  owe(5, 'flour', 1);
  owe(4, 'coins', 3);
  owe(9, 'bread', 1);
  owe(2, 'flour', 9);
  send('leave', { playerId: 'p:1' });
  pay(3, 9, 'bread', "Can't pay: lacks");
  t.p('p:2').position = { x: 10, y: 5 };
  pay(2, 4, 'coins');
  t.pass(1);
  send('startDay', {});
  pay(1, 5, 'flour');
  const rosa = t.game.world.kept.get('human p:1')!;
  rosa.items.push({ kind: 'bread', count: 1, age: 7 * DAY_MS - 1 });
  t.pass(1000);
  saved();
  send('endChapter', {});
  send('join', { name: 'Rosa', character: 'f1', description: '', tokenIdentifier: 'human p:1', coins: 1, chapter: { id: 5 }, deals: true });
  send('tellDebts', { playerId: 'p:2' });
  send('collect', { playerId: 'p:2', kind: 'flour', count: 1 }, "Can't collect: nothing");
  send('forgetCharacter', { character: 'human p:1' });
  expect([...seen].sort()).toEqual(['character', 'coins', 'items', 'news', 'outstanding', 'overdue', 'paid', 'paidLate', 'spoiled', 'told', 'told notPaid', 'told overdue', 'told paid', 'told unpaid', 'told youPaid', 'unpaid']);
});

test('what was stored and queued before there were debts still passes, and is saved without any of their fields', () => {
  const offer = { id: 'old', from: 'p:1', to: 'p:2', at: 1, left: 60_000, give: [{ what: 'coins', count: 1, when: 'now' as const }], want: [] };
  const t = coinsTown(PLAYERS, { world: { chapter: CHAPTER, offers: [offer] } });
  const { world } = t.game.takeDiff();
  expect(wrongFields(serializedWorld, world, 'world')).toEqual([]);
  expect(Object.keys(world)).not.toEqual(expect.arrayContaining(['debts']));
  expect(Object.keys(world)).not.toEqual(expect.arrayContaining(['kept']));
  expect(world.players.every((p) => !('knowsDebts' in p))).toBe(true);
  expect(wrong(boardWritingValidator, { asOf: 'morning', held: [] })).toEqual([]);
  expect(wrongFields(boardFields, { asOf: 'morning', standings: [] })).toEqual([]);
  expect(wrongFields(inputs.join.args, { name: 'Cy', character: 'f1', description: '', tokenIdentifier: 'c', coins: 2, chapter: { id: 5 } })).toEqual([]);
  const { left: _, at, ...queued } = offer;
  expect(wrongFields(inputs.offerTrade.args, { playerId: 'p:1', to: 'p:2', offer: 'o', give: queued.give, want: [], at })).toEqual([]);
});
