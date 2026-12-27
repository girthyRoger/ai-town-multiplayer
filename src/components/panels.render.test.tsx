// What the panels say (epics town-p59, town-beo, town-8lk.40), as the page is drawn from what the server sends.
import { jest } from '@jest/globals';
import { renderToStaticMarkup } from 'react-dom/server';
import { BUILDS } from '../../convex/aiTown/builds';
import { FIRES } from '../../convex/aiTown/fires';
import { FITTINGS } from '../../convex/aiTown/fittings';
import type { Placed } from '../../convex/aiTown/placed';
import { BRAM, person, placedTown, standing } from '../../convex/aiTown/placedTown.forTests';
import type { ServerGame } from '../hooks/serverGame';

// vite puts it into the page.
Object.assign(globalThis, { __ART_VERSION__: 'test' });
const answers: Record<string, unknown> = {};
jest.unstable_mockModule('convex/react', () => ({ useQuery: (name: string) => answers[name] }));
jest.unstable_mockModule('../../convex/_generated/api', () => ({ api: { world: { worldState: 'state', market: 'market', previousConversation: 'previous' }, messages: { listTrades: 'trades', listMessages: 'messages' } } }));
let { CharacterGear, CharacterTab, ThingPanel } = {} as typeof import('./PlayerDetails') & typeof import('./ThingPanels');
// They bring in the whole page, which takes long to compile the first time.
beforeAll(async () => {
  ({ CharacterGear, CharacterTab } = await import('./PlayerDetails'));
  ({ ThingPanel } = await import('./ThingPanels'));
}, 600_000);

const worldId = 'worlds:1' as any;
const gameOf = (...town: Parameters<typeof placedTown>) => ({ ...placedTown(...town).game, playerDescriptions: new Map() }) as unknown as ServerGame;
/** What a panel shows, as text; and its pictures, by their names, in order. */
const read = (html: string) => html.replace(/<[^>]+>/g, '|').replace(/\|+/g, '|').replaceAll('&#x27;', "'");
const pictures = (html: string) => [...html.matchAll(/ui\/([\w-]+)\.png/g)].map(([, name]) => name);

test('a character has what is in their arms and two sockets for tools, each with its bar and no number', () => {
  const belt = [{ kind: 'wooden axe', count: 1, wear: 80 }, { kind: 'copper hoe', count: 1 }];
  const game = gameOf([person('p:1', 5, 5, { carrying: { kind: 'wheat', count: 12 }, belt }), person('p:2', 7, 5, { belt: belt.slice(1) }), person('p:9', 9, 5, { human: undefined })]);
  const gear = (id: string) => renderToStaticMarkup(<CharacterGear game={game} playerId={id as any} />);
  expect(pictures(gear('p:1'))).toEqual(['wheat', 'wooden-axe', 'copper-hoe']);
  expect(gear('p:1')).toContain('title="wooden axe, nearly worn out"');
  expect(gear('p:1')).toContain('title="copper hoe"');
  expect(gear('p:1').match(/width:\d+%/g)).toEqual(['width:20%', 'width:100%']);
  expect(read(gear('p:1'))).toBe('|Arms|12|Belt|');
  expect(gear('p:2').match(/title="[^"]+"/g)).toEqual(['title="Empty"', 'title="copper hoe"', 'title="Empty"']);
  expect(gear('p:9').match(/title="Empty"/g)).toHaveLength(3);
});

const panel = (game: ServerGame, id: string) => renderToStaticMarkup(<ThingPanel thing={game.worldMap.things.find((t) => t.id === id)!} worldId={worldId} game={game} />);

test('of two campfires, each shows its own fire', () => {
  const placed = standing({ kind: 'fire pit', x: 3, y: 3, owner: undefined }, { kind: 'fire pit', x: 6, y: 3, owner: undefined });
  const game = gameOf([], { placed });
  game.world.things.set('fire-pit:6,3', { id: 'fire-pit:6,3', burnsFor: 1e6 });
  expect(read(panel(game, 'fire-pit:3,3'))).toContain('|None in it|');
  expect(read(panel(game, 'fire-pit:6,3'))).toContain('|Goes out in about ');
});

const site = (kind: string, brought: Array<{ kind: string; count: number }>, done: number, owner = BRAM as Placed['owner']) => {
  const game = gameOf([], { placed: standing({ kind, x: 3, y: 3, owner, site: { brought, done } }) });
  return panel(game, game.worldMap.things.at(-1)!.id);
};
const slots = (html: string) => [...html.matchAll(/ui-slot[^>]*title="([^"]+)"/g)].map(([, title]) => title);

test('a site shows whose it is, how far it is as a bar, and what waits there apart from what is built in, and not what it takes', () => {
  // All 40 planks were brought in the end, and the 25 that are built in are among them.
  const html = site('bakery', [{ kind: 'plank', count: 40 }, { kind: 'nails', count: 7 }], 25);
  expect(read(html)).toBe('|Owner|Bram|Progress|Waiting on site|15|7|Built in|25|');
  expect(slots(html)).toEqual(['15 planks', '7 nails', '25 planks']);
  // The second of four steps.
  expect(html.match(/width:\d+%/g)).toEqual(['width:100%', 'width:100%', 'width:0%', 'width:0%']);
  for (const takes of Object.values(BUILDS.bakery.takes)) expect(html).not.toMatch(new RegExp(`\\b${takes}\\b`));
});

test('where nothing waits, or nothing is built in yet, a site says so', () => {
  expect(read(site('smithy', [], 0))).toBe('|Owner|Bram|Progress|Waiting on site|Nothing waiting|Built in|Nothing yet|');
  expect(read(site('smithy', [{ kind: 'wood', count: 30 }], 30))).toBe('|Owner|Bram|Progress|Waiting on site|Nothing waiting|Built in|30|');
});

test("a campfire that is being built is nobody's", () => {
  expect(read(site('fire pit', [{ kind: 'wood', count: 2 }], 1, undefined))).toBe('|Progress|Waiting on site|1|Built in|1|');
});

test('whatever can be built, or built into a house, has a card as a site', () => {
  const takes = (kind: string) => Object.entries((BUILDS[kind] ?? FITTINGS[kind]).takes!).map(([of, count]) => ({ kind: of, count }));
  for (const kind of [...Object.keys(BUILDS), ...Object.keys(FITTINGS).filter((k) => FITTINGS[k].takes)]) expect(read(site(kind, takes(kind), 0))).toMatch(/\|Waiting on site\|.*\|Built in\|Nothing yet\|$/);
});

test('a building shows whose it is, and once it is worn how much of it is left, and one that nobody has that anyone may take it down', () => {
  const placed = standing({ kind: 'smithy', x: 3, y: 3 }, { kind: 'smithy', x: 10, y: 3 }, { kind: 'mill', x: 17, y: 3 }, { kind: 'workbench', x: 24, y: 3 });
  const { owner: _, ...abandoned } = placed.get('mill:17,3')!;
  placed.set('mill:17,3', abandoned as Placed);
  const game = gameOf([], { placed });
  game.world.things.set('smithy:10,3', { id: 'smithy:10,3', wear: 80 });
  expect(read(panel(game, 'smithy:3,3'))).toBe('|Owner|Bram|');
  expect(read(panel(game, 'smithy:10,3'))).toBe('|Owner|Bram|Condition|');
  expect(panel(game, 'smithy:10,3')).toContain('width:20%');
  expect(read(panel(game, 'mill:17,3'))).toBe('|Owner|Nobody|Anyone may take it down|');
  expect(read(panel(game, 'workbench:24,3'))).toBe('|Owner|Bram|Anyone can make tools here|');
});

/** A building of each kind, and all that can be fitted into it, with what else is so. */
const furnished = (people: Parameters<typeof placedTown>[0] = [], change: (placed: Map<string, Placed>) => void = () => {}) => {
  const placed = standing({ kind: 'smithy', x: 3, y: 3 }, { kind: 'sawmill', x: 10, y: 3 }, { kind: 'mill', x: 17, y: 3 }, { kind: 'bakery', x: 24, y: 3 }, { kind: 'house', x: 31, y: 3 });
  for (const kind of ['bed', 'chest']) placed.set(`${kind}:1`, { id: `${kind}:1`, kind, x: 90, y: 5, idleFor: 0, area: 'house:31,3' });
  change(placed);
  const game = gameOf(people, { placed });
  for (const [id, name] of [['p:1', 'Ada'], ['p:2', 'Rosa']]) game.playerDescriptions.set(id as any, { playerId: id, name, character: 'f2' } as any);
  const idOf = (kind: string) => game.worldMap.things.find((t) => t.kind === kind && placed.has(t.id))!.id;
  return { game, says: (kind: string) => read(panel(game, idOf(kind))), idOf };
};

test("all that is fitted into a building shows that it is the building's owner's", () => {
  const { says } = furnished();
  for (const kind of Object.keys(FITTINGS)) expect({ kind, says: says(kind) }).toEqual({ kind, says: expect.stringMatching(/^\|Owner\|Bram\|/) });
  // None has the town's fee.
  for (const kind of Object.keys(FITTINGS)) expect(says(kind)).not.toContain('Fee');
  for (const kind of ['bed', 'chest', 'millstone']) expect(says(kind)).toBe('|Owner|Bram|');
});

test("what is in nobody's building is nobody's, and what its owner asks for it is its price", () => {
  const nobodys = furnished([], (placed) => void delete placed.get('smithy:3,3')!.owner);
  expect(nobodys.says('anvil')).toMatch(/^\|Owner\|Nobody\|/);
  const priced = furnished([], (placed) => {
    for (const thing of placed.values()) if (['oven', 'bed'].includes(thing.kind)) thing.price = 7;
  });
  expect(priced.says('oven')).toContain('|Fee|A day here|7|Each pays for themselves, until morning|');
  expect(priced.says('bed')).toBe('|Owner|Bram|Fee|A night here|7|');
});

test('a bed shows who sleeps in it', () => {
  const { says } = furnished([person('p:1', 5, 5, { sleep: { on: 'bed', since: 0, thingId: 'bed:1' } as any })]);
  expect(says('bed')).toContain('|Asleep in it|Ada|');
});

test('the stove, and a hearth once it has a row in FIRES, show their fire as the campfire does', () => {
  const { game, says, idOf } = furnished();
  const stove = game.worldMap.things.find((t) => t.kind === 'stove')!.id;
  expect(read(panel(game, stove))).toMatch(/^\|Wood\|None in it\|Ingredients\|Nothing in it/);
  game.world.things.set(stove, { id: stove, burnsFor: 1e6, wear: 50, holds: [{ kind: 'pumpkin', count: 2 }] });
  expect(read(panel(game, stove))).toMatch(/^\|Wood\|\d\|Goes out in about \d+ hours?\|Ingredients\|2\|Condition\|$/);
  // Without it, it is a hearth with no fire.
  if (!FIRES.fireplace) expect(says('fireplace')).toBe('|Owner|Bram|');
  const row = FIRES.fireplace;
  FIRES.fireplace ??= FIRES['fire pit'];
  game.world.things.set(idOf('fireplace'), { id: idOf('fireplace'), burnsFor: 1e6 });
  expect(says('fireplace')).toMatch(/^\|Owner\|Bram\|Wood\|\d\|Goes out in about/);
  if (!row) delete FIRES.fireplace;
});

test('a rock shows only that ore comes back, once it was mined, and not what mining takes or gives', () => {
  const { game } = furnished();
  const rock = game.worldMap.things.find((t) => t.kind === 'iron rock')!.id;
  expect(read(panel(game, rock))).toBe('|');
  game.world.things.set(rock, { id: rock, minedFor: 5 });
  expect(read(panel(game, rock))).toBe('|The ore comes back after a while|');
});

test("the public building's counter is for anyone, and its chest shows what each has put away", () => {
  answers.state = { stores: [{ store: 'chest', name: 'Bram', look: 'f1', items: [{ kind: 'wheat', count: 3 }] }] };
  const { game } = furnished();
  const own = (kind: string) => game.worldMap.things.find((t) => t.kind === kind)!.id;
  expect(read(panel(game, own('counter')))).toBe('|Anyone may sell here|');
  expect(read(panel(game, own('chest')))).toBe('|Bram|3|');
});

const onMap = (kind: string) => {
  const game = gameOf([]);
  const thing = { id: `${kind}:1`, kind, cells: [[1, 1]] };
  return renderToStaticMarkup(<ThingPanel thing={thing} worldId={worldId} game={game} />);
};

test('the notices are on the board after the standings, each with its writer, as the plain text that it is', () => {
  const board = [{ kind: 'standings', standings: [{ place: 1, name: 'Rosa', coins: 12 }], asOf: 'morning' }];
  answers.market = { board, notices: [{ name: 'Bram', text: '<img src=x onerror=alert(1)> & logs' }, { name: 'Rosa', text: 'Bread, 3 coins' }] };
  const html = onMap('board');
  expect(html).not.toContain('<img src=x');
  expect(html).toContain('&lt;img src=x onerror=alert(1)&gt; &amp; logs');
  expect(read(html)).toMatch(/Rosa.*as of this morning.*Notices.*Bram:.*logs.*Rosa:.*Bread, 3 coins/);
  answers.market = { board, notices: [] };
  expect(read(onMap('board'))).toContain('|Notices|No notices are up.|');
});

test('the chest shows how many tools of a kind there are, each of which is there by itself', () => {
  const items = [{ kind: 'wooden axe', count: 1 }, { kind: 'copper ore', count: 8 }, { kind: 'wooden axe', count: 1, wear: 'nearly worn out' }];
  answers.state = { stores: [{ store: 'chest', name: 'Bram', look: 'f1', items }] };
  const html = onMap('chest');
  expect(html).toContain('title="8 copper ore"');
  expect(html).toContain('title="2 wooden axes"');
});

test('a trade shows the pictures of its goods', () => {
  answers.market = { debts: [] };
  answers.trades = [{ id: 't', text: 'Bram offered.', give: [{ what: 'copper axe', count: 1, when: 'now' }], want: [{ what: 'coins', count: 9, when: 'now' }] }];
  const html = renderToStaticMarkup(<CharacterTab tab="Deals" game={gameOf([])} playerId={'p:1' as any} worldId={worldId} scrollViewRef={{ current: null }} />);
  expect(pictures(html)).toEqual(['copper-axe', 'coin']);
});
