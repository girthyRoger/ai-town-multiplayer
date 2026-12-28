// The table in a house (town-eno.23): anyone sits at it, sets food out on it and eats there, and those without a chair stand beside it.
import { jest } from '@jest/globals';
import { feelingText } from './aiTown/mood';
import { DAY_MS } from './aiTown/clock';
import { HOUSE, NEWEST, NOW, homesTown, inRoom } from './aiTown/homesTown.forTests';
import { eat, grab, look, place, put, sit, stop, takeDown } from './town';

beforeEach(() => void jest.spyOn(Date, 'now').mockReturnValue(NOW));
afterEach(() => void jest.restoreAllMocks());

const at = (kind: string, x: number, y: number) => `${kind}:${inRoom(x, y).x},${inRoom(x, y).y}`;
const TABLE = at('table', 5, 7);
/** In the order of the room: two behind the table, and one at each end. */
const CHAIRS = [[5, 6], [6, 6], [4, 7], [7, 7]] as const;
const chairs = (...which: number[]) => which.map((i) => ({ id: at('chair', CHAIRS[i][0], CHAIRS[i][1]) }));
const LAID = { id: TABLE, holds: [{ kind: 'bread', count: 3 }, { kind: 'fish stew', count: 1 }] };
const FRONT = inRoom(5, 8);
type Town = Parameters<typeof homesTown>[0];
const town = (more: Town = {}) => homesTown({ bram: { at: inRoom(4, 8) }, rosa: { at: inRoom(7, 8) }, fitted: [{ id: TABLE }, ...chairs(0, 1, 2, 3)], ...more });
const carrying = (kind: string, count = 1) => ({ carrying: { kind, count } });
const HUNGRY = { hunger: { value: 20 }, mood: {} };

test('anyone sits on the nearest free chair, and stop gets them up; a table with none of them is not sat at', async () => {
  const t = await town();
  expect(await t.thing('Rosa', TABLE)).toMatchObject({ state: 'free', freeChairs: 4, text: "Bram's table. Nobody sits there; 4 chairs are free. There is no food on it.", actions: ['sit'] });
  expect(await t.as('Rosa', sit)).toEqual({ already: false, with: [], text: 'You sit down at the table. Nobody else sits there.' });
  expect(await t.as('Bram', sit)).toMatchObject({ with: ['Rosa'], text: 'You sit down at the table. Rosa sits there too.' });
  await t.engine();
  expect([await t.me('Rosa'), await t.me('Bram')]).toMatchObject([{ position: inRoom(7, 7), facing: { dx: -1, dy: 0 } }, { position: inRoom(4, 7), facing: { dx: 1, dy: 0 } }]);
  expect(await t.thing('Bram', TABLE)).toMatchObject({ state: '2 chairs free', sitters: ['you', 'Rosa'], text: 'Your table. You and Rosa sit there; 2 chairs are free. There is no food on it.', actions: [] });
  expect((await t.as('Bram', look)).me.doing).toMatchObject({ kind: 'sitting', text: 'sitting at a table' });
  await t.as('Rosa', stop);
  await t.engine();
  expect((await t.me('Rosa')).seat).toBeUndefined();
  expect(await t.thing('Bram', TABLE)).toMatchObject({ freeChairs: 3 });

  const bare = await town({ fitted: [{ id: TABLE }] });
  expect(await bare.thing('Rosa', TABLE)).toMatchObject({ freeChairs: 0, text: "Bram's table. It has no chairs. There is no food on it.", actions: [] });
  expect(await bare.refused('Rosa', sit)).toBe('There are no chairs at this table to sit on.');
  // From beside a chair that is out of reach of the table.
  const far = await town({ rosa: { at: inRoom(8, 8) } });
  expect(await far.as('Rosa', sit)).toMatchObject({ already: false });
});

test('chairs that come and go leave the others where they are', async () => {
  const t = await town({ fitted: [{ id: TABLE }, ...chairs(3)], bram: { at: inRoom(4, 8), ...carrying('chair') } });
  await t.as('Rosa', sit);
  await t.engine();
  expect((await t.me('Rosa')).seat).toMatchObject({ chair: 3 });
  await t.as('Bram', place);
  await t.engine();
  expect(await t.me('Rosa')).toMatchObject({ position: inRoom(7, 7), seat: { chair: 3 } });
  expect(await t.thing('Rosa', TABLE)).toMatchObject({ state: 'one chair free', freeChairs: 1 });
  // One that is sat on stays, and so does the table.
  await t.change('Bram', { position: FRONT });
  expect(await t.refused('Bram', grab, { kind: 'table' })).toBe("Someone sits at the table: it can't be taken up now.");
  await t.change('Bram', { position: inRoom(8, 8) });
  expect(await t.refused('Bram', grab, { kind: 'chair' })).toBe("Someone sits on the chair: it can't be taken up now.");
  expect((await t.thing('Bram', at('chair', 7, 7))).actions).toEqual([]);
});

test('up to ten pieces of food are set out, by anyone, and nothing else; anyone takes or eats of them', async () => {
  const t = await town({ rosa: { at: FRONT, ...carrying('bread', 5), ...HUNGRY }, states: [{ id: TABLE, holds: [{ kind: 'pumpkin pie', count: 7 }] }] });
  expect((await t.thing('Rosa', TABLE)).actions).toEqual(['sit', 'put', 'eat pumpkin pie']);
  expect(await t.as('Rosa', put, { kind: 'table' })).toMatchObject({ kind: 'bread', put: 3, into: 'table', holding: { kind: 'bread', count: 2 }, text: 'On it: 3 bread and 7 pumpkin pies.' });
  await t.engine();
  expect(await t.refused('Rosa', put, { kind: 'table' })).toBe('There is no more room on the table: 10 pieces of food are as much as it holds.');
  await t.change('Bram', carrying('plank', 2));
  expect(await t.refused('Bram', put, { kind: 'table' })).toMatch(/^Only food is set out on a table, and you're carrying 2 planks\./);
  await t.change('Bram', { carrying: undefined });
  expect(await t.as('Bram', grab, { kind: 'bread', count: 2 })).toMatchObject({ kind: 'bread', taken: 2, left: 1, from: 'table' });
  await t.engine();
  expect(await t.refused('Bram', grab, { kind: 'bread', count: 3 })).toBe('There is only 1 bread on this table.');
  // A seated guest eats from the table, with nothing in their arms.
  await t.change('Rosa', { carrying: undefined });
  await t.as('Rosa', sit);
  await t.engine();
  expect(await t.as('Rosa', eat, { food: 'pumpkin pie' })).toMatchObject({ kind: 'pumpkin pie', already: false });
  await t.engine(6000);
  expect(await t.me('Rosa')).toMatchObject({ seat: { thingId: TABLE }, hunger: { value: expect.any(Number) } });
  expect((await t.me('Rosa')).hunger.value).toBeGreaterThan(95);
  expect((await t.thing('Rosa', TABLE)).text).toMatch(/On it: 1 bread and 6 pumpkin pies\.$/);
});

test('food on it is in the way of taking up the table and taking down the house, and is stale and gone as on the floor of a room', async () => {
  const t = await town({ bram: { at: FRONT }, states: [LAID] });
  expect(await t.refused('Bram', grab, { kind: 'table' })).toBe("The table can't be taken up until it is empty. Still on it: bread and fish stews.");
  await t.change('Bram', { inside: undefined, position: { x: 7, y: 11 } });
  expect(await t.refused('Bram', takeDown)).toMatch(/bread and fish stew on the table/);
  await t.change('Bram', { inside: HOUSE, position: FRONT });
  const text = async () => (await t.thing('Bram', TABLE)).text;
  // A stew keeps 5 days in a room, and bread 7.
  for (const [days, told] of [[4, 'On it: 3 bread and 1 stale fish stew.'], [5.5, 'On it: 3 stale bread.'], [7.5, 'There is no food on it.']] as const) {
    await t.db.patch(t.worldId, { clock: { time: days * DAY_MS } });
    expect(await text()).toContain(told);
  }
});

test('an older CLI is not seated at a table, for which it has no words', async () => {
  const t = await town();
  for (const older of ['0.4.21', '0.4.25']) expect(await t.refused('Rosa', sit, {}, older)).toBe("There's nowhere to sit within reach, and nowhere in view.");
  // It is told of the table once it knows furniture, and of the food there.
  expect((await t.as('Rosa', look, {}, '0.4.25')).things.find((x: any) => x.id === TABLE)).toMatchObject({ freeChairs: 4, actions: [] });
  expect(await t.as('Rosa', sit, {}, NEWEST)).toMatchObject({ already: false });
});

/** Bram, Rosa and three guests; `at`: where each stands. */
async function company(where: ReadonlyArray<readonly [number, number]>) {
  const t = await town({ states: [LAID] });
  const { players } = await t.db.get(t.worldId);
  const rest = { hunger: { value: 20 }, mood: { level: 2, feelings: [] }, energy: { value: 90 }, social: { value: 60 } };
  const guests = ['Cleo', 'Dov', 'Esme'].map((name, i) => ({ ...players[1], id: `p:${i + 3}`, human: `key-${name}` }));
  await t.db.patch(t.worldId, { players: [...players, ...guests].map((p, i) => ({ ...p, ...rest, position: inRoom(...(where[i] as [number, number])) })) });
  for (const [i, name] of ['Cleo', 'Dov', 'Esme'].entries()) await t.db.insert('playerDescriptions', { worldId: t.worldId, playerId: `p:${i + 3}`, name, description: '', character: 'f1' });
  return t;
}

test('five have a supper: four sit and one stands, all in one talk that nobody gets up for, and all eat (criteria 2, 3, 5, 9)', async () => {
  const t = await company([[5, 5], [6, 5], [4, 8], [7, 8], [5, 8]]);
  let told: any[] = [];
  await t.engine(0, (game) => {
    let now = NOW;
    const p = (i: number) => game.world.players.get(`p:${i}` as any)!;
    const input = (name: any, args: any) => { game.beginStep(now); return game.handleInput(now, name, args); };
    const pass = (seconds: number) => {
      for (let i = 0; i < seconds * 2; i++) {
        for (const id of game.world.players.keys()) game.handleInput(now, 'touch', { playerId: id });
        game.beginStep(now);
        game.tick((now += 500));
      }
    };
    for (const i of [1, 2, 3, 4]) input('sit', { playerId: `p:${i}`, thingId: TABLE, chair: i - 1 });
    const seats = () => [1, 2, 3, 4].map((i) => p(i).seat?.chair);
    expect(seats()).toEqual([0, 1, 2, 3]);
    expect(() => input('sit', { playerId: 'p:5', thingId: TABLE, chair: 0 })).toThrow('All chairs are taken');
    // From one end to the other; then one is invited, one joins and is welcomed, and one who stands across the table is.
    input('startConversation', { playerId: 'p:3', invitee: 'p:4' });
    const talk = [...game.world.conversations.values()][0];
    input('acceptInvite', { playerId: 'p:4', conversationId: talk.id });
    pass(1);
    expect(talk.state()?.state).toBe('talking');
    input('inviteToGroup', { playerId: 'p:3', conversationId: talk.id, invitee: 'p:1' });
    input('answerGroupInvite', { playerId: 'p:1', conversationId: talk.id, accept: true });
    for (const joiner of ['p:2', 'p:5']) {
      input('joinIn', { playerId: joiner, conversationId: talk.id });
      pass(1);
      // Who eats while they wait to be let in, on their chair or beside the table, is still waiting.
      input('eat', { playerId: joiner, food: 'bread' });
      input('welcome', { playerId: 'p:4', conversationId: talk.id, joiner });
      pass(1);
    }
    expect(talk.participants.size).toBe(5);
    expect(seats()).toEqual([0, 1, 2, 3]);
    expect(p(5).position).toEqual(FRONT);
    // One bread short: the fifth has the stew.
    game.world.things.set(TABLE, { id: TABLE, holds: [{ kind: 'bread', count: 4 }, { kind: 'fish stew', count: 1 }] });
    for (const i of [1, 2, 3, 4, 5]) input('eat', { playerId: `p:${i}`, food: i === 5 ? 'fish stew' : 'bread' });
    pass(10);
    expect([1, 2, 3, 4, 5].map((i) => p(i).hunger!.value! > 95)).toEqual(Array(5).fill(true));
    expect(game.world.things.get(TABLE)).toBeUndefined();
    expect([talk.participants.size, ...seats()]).toEqual([5, 0, 1, 2, 3]);
    // Those who sit are lifted twice as much as the one who stands, once each.
    const lifts = [1, 2, 3, 4, 5].map((i) => p(i).mood!.feelings.filter((f) => f.kind === 'sharedMeal').map((f) => f.share ?? 1));
    expect(lifts).toEqual([[2], [2], [2], [2], [1]]);
    told = (game as any).events.map((e: any) => e.data).filter((d: any) => d.kind === 'feeling' && d.feeling === 'sharedMeal' && d.playerId === 'p:1');
  });
  expect(feelingText('sharedMeal', undefined, told[0].with, told[0].share)).toMatch(/^You shared a meal with .*: it lifts your mood somewhat\.$/);
});

test('a guest from further off comes to the table, and who sits there keeps their seat; a meal is shared there in no talk at all', async () => {
  const t = await company([[5, 5], [8, 8], [3, 7], [8, 7], [8, 6]]);
  await t.engine(0, (game) => {
    let now = NOW;
    const p = (i: number) => game.world.players.get(`p:${i}` as any)!;
    const input = (name: any, args: any) => { game.beginStep(now); return game.handleInput(now, name, args); };
    const pass = (seconds: number) => {
      for (let i = 0; i < seconds * 2; i++) { game.beginStep(now); game.tick((now += 500)); }
    };
    input('sit', { playerId: 'p:1', thingId: TABLE, chair: 0 });
    input('sit', { playerId: 'p:3', thingId: TABLE, chair: 2 });
    input('startConversation', { playerId: 'p:1', invitee: 'p:2' });
    const talk = [...game.world.conversations.values()][0];
    input('acceptInvite', { playerId: 'p:2', conversationId: talk.id });
    pass(15);
    expect([talk.state()?.state, p(1).seat?.chair]).toEqual(['talking', 0]);
    // Neither is in it with the other.
    for (const i of [1, 3]) input('eat', { playerId: `p:${i}`, food: 'bread' });
    pass(10);
    for (const i of [1, 3]) expect(p(i).mood!.feelings.filter((f) => f.kind === 'sharedMeal')).toMatchObject([{ share: 2 }]);
    expect(p(2).mood!.feelings.filter((f) => f.kind === 'sharedMeal')).toEqual([]);
  });
});
