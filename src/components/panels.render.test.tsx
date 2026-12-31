// What the panels say (epics town-p59, town-beo, town-8lk.40), as the page is drawn from what the server sends.
import { jest } from '@jest/globals';
import { renderToStaticMarkup } from 'react-dom/server';
import { BUILDS } from '../../convex/aiTown/builds';
import { reap, sow, tilled, water, plotOf, Cell } from '../../convex/aiTown/soil';
import { FIRES } from '../../convex/aiTown/fires';
import { FURNITURE } from '../../convex/aiTown/furniture';
import { FITTINGS } from '../../convex/aiTown/fittings';
import { waresFor } from '../../convex/aiTown/merchant';
import { HORSE_ID, MERCHANT_ID, STOP } from '../../convex/aiTown/merchantPlace';
import type { Placed } from '../../convex/aiTown/placed';
import { DAY_MS } from '../../convex/aiTown/clock';
import { freshMood } from '../../convex/aiTown/mood';
import { STACK_KINDS, STALE_FROM } from '../../convex/aiTown/stacks';
import { BRAM, person, placedTown, standing } from '../../convex/aiTown/placedTown.forTests';
import type { ServerGame } from '../hooks/serverGame';

// vite puts it into the page.
Object.assign(globalThis, { __ART_VERSION__: 'test' });
// What the server answers to each query: nothing is on any counter, and there is nothing in a chest.
const answers: Record<string, unknown> = { counters: [], stored: [] };
jest.unstable_mockModule('../hooks/useSteadyQuery.ts', () => ({ useSteadyQuery: (name: string, args: unknown) => (args === 'skip' ? undefined : answers[name]) }));
jest.unstable_mockModule('../../convex/_generated/api', () => ({ api: { world: { worldState: 'state', countersNow: 'counters', gameDescriptions: 'descriptions', storedIn: 'stored', market: 'market', previousConversation: 'previous' }, messages: { listTrades: 'trades', listMessages: 'messages' } } }));
let Conversation = {} as typeof import('../../convex/aiTown/conversation').Conversation;
let { CharacterGear, CharacterTab, FieldPanel, ThingPanel, PublicHousePanel } = {} as typeof import('./PlayerDetails') & typeof import('./ThingPanels');
// They bring in the whole page, which takes long to compile the first time.
beforeAll(async () => {
  ({ CharacterGear, CharacterTab } = await import('./PlayerDetails'));
  ({ FieldPanel, ThingPanel, PublicHousePanel } = await import('./ThingPanels'));
  ({ Conversation } = await import('../../convex/aiTown/conversation'));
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
  expect(read(panel(game, 'workbench:24,3'))).toBe('|Owner|Bram|Anyone can make tools and furniture here|Ingredients|Nothing in it.|');
});

/** A building of each kind, and all that can be fitted into it, with what else is so. */
const furnished = (people: Parameters<typeof placedTown>[0] = [], change: (placed: Map<string, Placed>) => void = () => {}) => {
  const placed = standing({ kind: 'smithy', x: 3, y: 3 }, { kind: 'sawmill', x: 10, y: 3 }, { kind: 'mill', x: 17, y: 3 }, { kind: 'bakery', x: 24, y: 3 }, { kind: 'house', x: 31, y: 3 });
  for (const kind of Object.keys(FURNITURE)) placed.set(`${kind}:1`, { id: `${kind}:1`, kind, x: 90, y: 5 + Object.keys(FURNITURE).indexOf(kind) * 2, idleFor: 0, area: 'house:31,3' });
  change(placed);
  const game = gameOf(people, { placed });
  for (const [id, name] of [['p:1', 'Ada'], ['p:2', 'Rosa']]) game.playerDescriptions.set(id as any, { playerId: id, name, character: 'f2' } as any);
  const idOf = (kind: string) => game.worldMap.things.find((t) => t.kind === kind && placed.has(t.id))!.id;
  return { game, says: (kind: string) => read(panel(game, idOf(kind))), panelOf: (kind: string) => panel(game, idOf(kind)), idOf };
};

test("all that is fitted into a building shows that it is the building's owner's", () => {
  const { says } = furnished();
  for (const kind of Object.keys(FITTINGS)) expect({ kind, says: says(kind) }).toEqual({ kind, says: expect.stringMatching(/^\|Owner\|Bram\|/) });
  // None has the town's fee.
  for (const kind of Object.keys(FITTINGS)) expect(says(kind)).not.toContain('Fee');
  for (const kind of ['bed', 'millstone']) expect(says(kind)).toBe('|Owner|Bram|');
});

test('the panel of a house has the word for the home that it is, and that of a workshop once there is a bed above it (town-eno.27, town-1cf.2)', () => {
  expect(furnished().says('house')).toBe('|Owner|Bram|Home|Comfortable|');
  expect(furnished([], (placed) => ['bed:1', 'iron bed:1'].forEach((id) => placed.delete(id))).says('house')).toBe('|Owner|Bram|Home|Bare|');
  expect(furnished().says('smithy')).toBe('|Owner|Bram|');
  expect(furnished([], (placed) => void (placed.get('bed:1')!.area = 'smithy:3,3')).says('smithy')).toBe('|Owner|Bram|Home|Plain|');
});

test("what is in nobody's building is nobody's, and what its owner asks for it is its price", () => {
  const nobodys = furnished([], (placed) => void delete placed.get('smithy:3,3')!.owner);
  expect(nobodys.says('anvil')).toMatch(/^\|Owner\|Nobody\|/);
  const byDay = ['oven', 'furnace', 'anvil', 'millstone', 'saw bench'];
  const priced = furnished([], (placed) => {
    for (const thing of placed.values()) if ([...byDay, 'bed'].includes(thing.kind)) thing.price = 7;
  });
  for (const kind of byDay) expect(priced.says(kind)).toContain('|Fee|A day here|7|Each pays for themselves, until morning|');
  expect(priced.says('bed')).toBe('|Owner|Bram|Fee|A night here|7|');
});

test('a bed names the guest who sleeps in it, and of its owner, who is named already, says only that they do', () => {
  const asleep = (human: string) => furnished([person('p:1', 5, 5, { human, sleep: { on: 'bed', since: 0, thingId: 'bed:1' } as any })]).says('bed');
  expect(asleep('character:ada')).toBe('|Owner|Bram|Asleep in it|Ada|');
  expect(asleep(BRAM.character)).toBe('|Owner|Bram|Asleep in it|');
});

test('a lean-to shows whose it is, what a night costs and how much straw is left, or that there is none; and one that nobody has, that it is for anyone', () => {
  const roof = { kind: 'lean-to', x: 3, y: 3, price: 4 };
  const nobodys = { kind: 'lean-to', x: 3, y: 3, owner: undefined };
  const straw = { kind: 'straw bed', x: 3, y: 3, owner: undefined, area: 'lean-to:3,3' };
  const game = gameOf([], { placed: standing(roof, straw) });
  game.world.things.set('straw-bed:3,3', { id: 'straw-bed:3,3', wear: 40 });
  // The straw is no thing by itself.
  expect(game.worldMap.things.map((t) => t.id)).not.toContain('straw-bed:3,3');
  expect(read(panel(game, 'lean-to:3,3'))).toBe('|Owner|Bram|Fee|A night here|4|Straw|');
  expect(panel(game, 'lean-to:3,3')).toContain('width:60%');
  expect(read(panel(gameOf([], { placed: standing(roof) }), 'lean-to:3,3'))).toMatch(/\|Straw\|None in it\|$/);
  expect(read(panel(gameOf([], { placed: standing(nobodys) }), 'lean-to:3,3'))).toContain('|Nobody|Anyone may sleep here, or take it down|');
});

test('nobody is told to be at work at a thing: they are drawn there', () => {
  const at = (doing: string, thingId: string) => ({ crafting: { doing, thingId, left: 1, done: 0, count: 1, makes: 'copper' } as any });
  const { game, says, idOf } = furnished();
  const rock = game.worldMap.things.find((t) => t.kind === 'copper rock')!.id;
  game.world.things.set(rock, { id: rock, minedFor: 5 });
  const idle = [says('furnace'), says('anvil'), read(panel(game, rock))];
  const busy = furnished([person('p:1', 5, 5, at('smelting', idOf('furnace'))), person('p:2', 7, 5, at('mining', rock))]);
  busy.game.world.things.set(rock, { id: rock, minedFor: 5 });
  expect([busy.says('furnace'), busy.says('anvil'), read(panel(busy.game, rock))]).toEqual(idle);
});

test('the stove, and a hearth once it has a row in FIRES, show their fire as the campfire does', () => {
  const { game, says, idOf } = furnished();
  const stove = game.worldMap.things.find((t) => t.kind === 'stove')!.id;
  expect(read(panel(game, stove))).toMatch(/^\|Wood\|None in it\|Ingredients\|Nothing in it/);
  game.world.things.set(stove, { id: stove, burnsFor: 1e6, wear: 50, holds: [{ kind: 'pumpkin', count: 2 }] });
  expect(read(panel(game, stove))).toMatch(/^\|Wood\|Goes out in about \d+ hours?\|Ingredients\|2\|Condition\|$/);
  // Without it, it is a hearth with no fire.
  if (!FIRES.fireplace) expect(says('fireplace')).toBe('|Owner|Bram|');
  const row = FIRES.fireplace;
  FIRES.fireplace ??= FIRES['fire pit'];
  game.world.things.set(idOf('fireplace'), { id: idOf('fireplace'), burnsFor: 1e6 });
  expect(says('fireplace')).toMatch(/^\|Owner\|Bram\|Wood\|Goes out in about/);
  if (!row) delete FIRES.fireplace;
});

test('a rock that was mined shows only that its ore comes back, and not what mining takes or gives', () => {
  const { game } = furnished();
  const rock = game.worldMap.things.find((t) => t.kind === 'iron rock')!.id;
  game.world.things.set(rock, { id: rock, minedFor: 5 });
  expect(read(panel(game, rock))).toBe('|The ore comes back after a while|');
});

const ware = (kind: string, price: number, ...items: object[]) => ({ kind, price, items: items.map((item) => ({ kind, count: 1, ...item })) });

test("a counter shows what its owner sells and wants, at a price each, and does not name them twice; one tool is beside another, each with its bar", () => {
  const { panelOf, says, idOf } = furnished();
  answers.counters = [{ counter: 'counter:elsewhere', name: 'Rosa', wares: [ware('bread', 3, {})], orders: [], asOf: 0 }];
  expect(says('counter')).toBe('|Owner|Bram|Nothing for sale or wanted|');
  const wares = [ware('plank', 2, { count: 12 }), ware('iron axe', 9, { wear: 80 }, {})];
  answers.counters = [{ counter: idOf('counter'), name: 'Bram', wares, orders: [{ kind: 'wood', price: 3, left: 4 }], asOf: 0 }];
  expect(says('counter')).toBe('|Owner|Bram|For sale|12|2| each|9| each|Wanted|4|3| each|');
  const html = panelOf('counter');
  expect(slots(html)).toEqual(['12 planks', 'iron axe', 'iron axe, nearly worn out', '4 wood']);
  expect(html.match(/width:\d+%/g)).toEqual(['width:100%', 'width:20%']);
  answers.counters = [];
});

test('what is on a counter is as it is by now: food goes stale there, and then is gone', () => {
  const { game, says, panelOf, idOf } = furnished();
  const keeps = STACK_KINDS.bread.keepsMs!;
  answers.counters = [{ counter: idOf('counter'), name: 'Bram', wares: [ware('bread', 3, { count: 2 })], orders: [], asOf: 1000 }];
  game.world.clock = { time: 1000 };
  expect(slots(panelOf('counter'))).toEqual(['2 bread']);
  game.world.clock = { time: 1000 + STALE_FROM * keeps };
  expect(slots(panelOf('counter'))).toEqual(['2 stale bread']);
  game.world.clock = { time: 1000 + keeps };
  expect(says('counter')).toBe('|Owner|Bram|Nothing for sale or wanted|');
  answers.counters = [];
});

test("a chest in a house shows what its owner has in it, each tool by itself, and once the house is nobody's whose each part is", () => {
  const mine = furnished();
  expect(mine.says('chest')).toBe('|Owner|Bram|Nothing in it|');
  const items = [{ kind: 'wooden axe', count: 2, wear: 60 }, { kind: 'wheat', count: 500 }, { kind: 'wooden axe', count: 1 }, { kind: 'bread', count: 2, freshness: 'stale' }];
  answers.stored = [{ store: 'chest:1', name: 'Bram', look: 'f1', items }];
  expect(mine.says('chest')).toBe('|Owner|Bram|500|2|');
  expect(slots(mine.panelOf('chest'))).toEqual(['500 wheat', '2 stale bread', 'wooden axe', 'wooden axe', 'wooden axe']);
  expect(mine.panelOf('chest').match(/width:\d+%/g)).toEqual(['width:100%', 'width:40%', 'width:40%']);
  // Many worn alike are one, with how many: a chest has no limit.
  answers.stored = [{ store: 'chest:1', name: 'Bram', look: 'f1', items: [{ kind: 'wooden axe', count: 270, wear: 80 }] }];
  expect(slots(mine.panelOf('chest'))).toEqual(['270 wooden axes, nearly worn out']);
  const nobodys = furnished([], (placed) => void delete placed.get('house:31,3')!.owner);
  answers.stored = [{ store: 'chest:1', name: 'Rosa', look: 'f2', items: [{ kind: 'wheat', count: 3 }] }, { store: 'chest:1', name: 'Bram', look: 'f1', items: [{ kind: 'wheat', count: 7 }] }];
  expect(nobodys.says('chest')).toBe('|Owner|Nobody|Bram|7|Rosa|3|');
  answers.stored = [];
});

test("the public building's counter is for anyone, and shows what each has on it; and its chest shows what each has put away", () => {
  answers.state = { stores: [{ store: 'chest', name: 'Bram', look: 'f1', items: [{ kind: 'wheat', count: 3 }] }] };
  const { game } = furnished();
  const own = (kind: string) => game.worldMap.things.find((t) => t.kind === kind)!.id;
  expect(read(panel(game, own('counter')))).toBe('|Anyone may sell here|');
  answers.counters = [
    { counter: own('counter'), name: 'Bram', wares: [ware('plank', 2, { count: 12 })], orders: [], asOf: 0 },
    { counter: own('counter'), name: 'Rosa', wares: [], orders: [{ kind: 'wood', price: 3, left: 4 }], asOf: 0 },
  ];
  expect(read(panel(game, own('counter')))).toBe('|Bram|For sale|12|2| each|Rosa|Wanted|4|3| each|');
  answers.counters = [];
  expect(read(panel(game, own('chest')))).toBe('|Bram|3|');
});

const onMap = (kind: string) => {
  const game = gameOf([]);
  const thing = { id: `${kind}:1`, kind, cells: [[1, 1]] };
  return renderToStaticMarkup(<ThingPanel thing={thing} worldId={worldId} game={game} />);
};

test('the public house shows its condition: run-down, with the wood still wanted, or in good repair (town-eno.42)', () => {
  const card = (things: object[]) => read(renderToStaticMarkup(<PublicHousePanel game={{ ...gameOf([]), world: { things: new Map(things.map((x: any) => [x.id, x])) } } as any} />));
  expect(card([{ id: 'public-house', wear: 40 }])).toContain('Run-down: it holds no heat. 12 of 30 wood still wanted.');
  expect(card([])).toContain('In good repair: warmer while its stove is lit.');
});

test('the board has the day, then the hard winter with what the town has of what it needs; good days are neither there nor on a sheet', async () => {
  const { CharacterTop } = await import('./PlayerDetails');
  answers.market = { board: [{ kind: 'day', text: '', lines: [], day: 46, days: 168 }, { kind: 'winter', text: 'It is on.', lines: ['For characters.'], day: 45, asOf: 'morning', stock: { food: 80, wood: 95, warmBeds: 4 }, need: { food: 120, wood: 170, warmBeds: 5 }, dead: [{ name: 'Cy', day: 45, of: 'cold' }] }], notices: [] };
  expect(read(onMap('board'))).toMatch(/^\|Day 46 of 168\|The hard winter\|It is on\.\|Food, in meals\|80\| of 120\|Firewood\|95\| of 170\|Warm beds\|4\| of 5\|as of this morning\|While it lasts.*Died in the winter: Cy, on day 45, of the cold\.\|Notices/);
  const sheet = (own: object) => renderToStaticMarkup(<CharacterTop game={gameOf([person('p:1', 5, 5, { coins: 12, ...own })])} playerId={'p:1' as any} />);
  expect(read(sheet({ goodTime: 34.5 * DAY_MS }))).toBe('|12|');
});

test('a character has a gauge of their warmth only while there is one, with where cold and freezing begin marked, in the colour of the word', async () => {
  const { CharacterTop } = await import('./PlayerDetails');
  const top = (own: object) => renderToStaticMarkup(<CharacterTop game={gameOf([person('p:1', 5, 5, own as any)])} playerId={'p:1' as any} />);
  const gauge = (value: number, level: number) => /aria-label="Warmth".*/.exec(top({ warmth: { value, level } }))![0];
  expect(top({})).not.toContain('Warmth');
  for (const [value, level, colour] of [[90, 0, '#ef8f3c'], [40, 1, '#8fd0f0'], [10, 2, '#4d8fe0']] as const) {
    expect(gauge(value, level)).toContain(`background:${colour}`);
    expect(gauge(value, level).match(/bg-white/g)).toHaveLength(2);
  }
});

test('a character has what their body suffers from beside their needs, with how bad each is, and bars for what it can still do under About', async () => {
  const { CharacterTab, CharacterTop } = await import('./PlayerDetails');
  const { conditionAt } = await import('../../convex/aiTown/body');
  const sheet = (own: object) => {
    const props: any = { game: gameOf([person('p:1', 5, 5, own as any)]), playerId: 'p:1' };
    return { top: read(renderToStaticMarkup(<CharacterTop {...props} />)), about: renderToStaticMarkup(<CharacterTab tab="About" {...props} />) };
  };
  const ill = sheet({ hunger: { value: 100, level: 0 }, body: { conditions: [conditionAt('starvation', 10), conditionAt('hypothermia', 90), conditionAt('frostbite', 40, 'hands')] } });
  expect(ill.top.replaceAll('|', '')).toContain('Hypothermia, extremeFrostbite in the hands, moderateStarvation, minor');
  expect([...ill.about.matchAll(/capitalize">(\w+)<.*?width:(\d+)%/g)].map(([, name, width]) => `${name} ${width}`)).toEqual(['consciousness 25', 'strength 25', 'moving 40', 'circulation 100', 'digestion 100', 'healing 100']);
  const well = sheet({ hunger: { value: 100, level: 0 }, body: { conditions: [] } });
  expect(well.top).toContain('|Healthy|');
  // One without a body, as a built-in character is.
  const none = sheet({});
  expect([none.top.includes('Healthy'), none.about.includes('consciousness')]).toEqual([false, false]);
});

test('a character has their trade under their name, and the board has everyone’s (town-3fb.21)', async () => {
  const { CharacterTrade } = await import('./PlayerDetails');
  const under = (practice?: object) => read(renderToStaticMarkup(<CharacterTrade game={gameOf([person('p:1', 5, 5, { practice } as any)])} playerId={'p:1' as any} />));
  expect(under({ day: 1, trade: 'farmer', days: [{}] })).toBe('|farmer|');
  expect([under({ day: 1, days: [{}] }), under()].join('').replaceAll('|', '')).toBe('');
  answers.market = { board: [{ kind: 'standings', standings: [], asOf: 'morning' }, { kind: 'trades', asOf: 'morning', trades: [], lines: ['Farmer: Rosa and Bram', 'No trade: Cy'] }], notices: [] };
  expect(read(onMap('board'))).toMatch(/Trades\|Farmer: Rosa and Bram\|No trade: Cy\|/);
});

test('a phone has the word for the mood in its peek, and what they are used to below, where the desktop has both', async () => {
  const { CharacterNow, CharacterTop } = await import('./PlayerDetails');
  const game = gameOf([person('p:1', 5, 5, { mood: freshMood() })]);
  const [top, now] = [CharacterTop, CharacterNow].map((Part) => (compact: boolean) => read(renderToStaticMarkup(<Part game={game} playerId={'p:1' as any} compact={compact} />)));
  expect(top(true)).toContain('|neutral|');
  expect(now(true)).not.toContain('|neutral|');
  expect(now(false)).toMatch(/neutral.*Used to/);
  expect(top(false)).not.toContain('neutral');
  expect([top(true), top(false)].join()).not.toContain('Used to');
  expect(now(true)).toContain('|Used to');
});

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

test('the chest of the town shows each tool by itself, with its bar', () => {
  const items = [{ kind: 'wooden axe', count: 1, wear: 80 }, { kind: 'copper ore', count: 8 }, { kind: 'wooden axe', count: 1 }];
  answers.state = { stores: [{ store: 'chest', name: 'Bram', look: 'f1', items }] };
  const html = onMap('chest');
  expect(slots(html)).toEqual(['8 copper ore', 'wooden axe', 'wooden axe, nearly worn out']);
});

test('a conversation stays with whoever has left it, and says so, while the others go on (town-o2u)', () => {
  const names = ['Ada', 'Rosa', 'Finn'].map((name, i) => ({ playerId: `p:${i + 1}`, name, character: 'f2' }));
  const game = placedTown(names.map(({ playerId }, i) => person(playerId, 5 + i, 5))).game as any;
  for (const n of names) game.playerDescriptions.set(n.playerId, n);
  answers.descriptions = { playerDescriptions: names };
  answers.trades = [];
  answers.previous = null;
  answers.messages = [['p:1', 'Goodbye both.', 20], ['p:2', 'Shall we fish?', 40]].map(([author, text, _creationTime]) => ({ _id: text, author, authorName: 'X', text, _creationTime }));
  const participants = names.map(({ playerId }) => ({ playerId, invited: 5, status: { kind: 'participating' as const, started: 10 } }));
  const talk = new Conversation({ id: 'c:9', creator: 'p:1', created: 5, numMessages: 2, grown: true, participants });
  game.world.conversations.set(talk.id, talk);
  const leave = (id: string, at: number) => talk.leave(game, at, game.world.players.get(id));
  const shown = (id: string) => read(renderToStaticMarkup(<CharacterTab tab="Talk" game={game} playerId={id as any} worldId={worldId} scrollViewRef={{ current: null }} />)).replace(/\|X\|[^|]+\|/g, '|');

  expect(shown('p:1')).toMatch(/^\|Talking with Rosa and Finn\|/);
  leave('p:1', 30);
  expect(shown('p:1')).toBe('|Last talked with Rosa and Finn|Ada joined the conversation.|Rosa joined the conversation.|Finn joined the conversation.|Goodbye both.|Ada left the conversation.|Shall we fish?|');
  expect(shown('p:2')).toMatch(/^\|Talking with Finn\|.*Ada left the conversation/);
  // Down to one, who can still answer.
  leave('p:3', 50);
  expect(shown('p:2')).toMatch(/^\|Talking with Finn\|.*Shall we fish\?\|Finn left the conversation\.\|$/);
  expect(shown('p:3')).toMatch(/^\|Last talked with Rosa and Ada\|/);
  // As on desktop, where the newest is at the bottom: what they talked of before is above, and messages can be told from the rest (town-pr2).
  answers.previous = { id: 'c:1', created: 1, ended: 4, participants: ['p:1', 'p:2'] };
  const newestLast = renderToStaticMarkup(<CharacterTab tab="Talk" game={game} playerId={'p:2' as any} worldId={worldId} scrollViewRef={{ current: null }} newestLast />);
  expect(read(newestLast)).toMatch(/^\|Earlier with Ada\|.*\|Talking with Finn\|/);
  expect(newestLast.match(/data-said/g)).toHaveLength(4);
  answers.previous = null;
  // One they are in now comes first.
  const next = new Conversation({ id: 'c:10', creator: 'p:1', created: 60, numMessages: 0, participants: [participants[0], { ...participants[2] }] });
  game.world.conversations.set(next.id, next);
  expect(shown('p:1')).toMatch(/^\|Talking with Finn\|/);
});

test('a trade shows the pictures of its goods', () => {
  answers.market = { debts: [] };
  answers.trades = [{ id: 't', text: 'Bram offered.', give: [{ what: 'copper axe', count: 1, when: 'now' }], want: [{ what: 'coins', count: 9, when: 'now' }] }];
  const html = renderToStaticMarkup(<CharacterTab tab="Deals" game={gameOf([])} playerId={'p:1' as any} worldId={worldId} scrollViewRef={{ current: null }} />);
  expect(pictures(html)).toEqual(['copper-axe', 'coin']);
});

test('the visiting merchant and the horse both show what is for sale, its price, and what is sold out (town-3fb.18)', () => {
  const wares = waresFor(2, []).map((w) => (w.kind === 'lollipop' ? { ...w, left: 0 } : w));
  const visit = { state: 'selling' as const, way: [[31, 25]], walked: 0, walkedFor: 0, at: STOP, wares, flute: { left: 9e6, seed: 1 } };
  const game = gameOf([], { world: { merchant: { chapter: 5, been: [], prices: [], visit } } });
  const said = '|visiting merchant|2|Rock candy|10|Lollipop|Sold out|2|Chocolate|10|2|Candy cane|10|1|Pot of tea|20|2|Wrapped gift|30|';
  for (const id of [MERCHANT_ID, HORSE_ID]) expect(read(panel(game, id))).toBe(said);
});

test('a field tells each crop once, however many stages it is at and whoever watered it', () => {
  const by = (name: string) => ({ character: name, name });
  const dry: Cell = { is: 'dry', crop: 'wheat', age: 3 * DAY_MS, left: DAY_MS, by: by('Clover') };
  const cells: Cell[] = [reap(), { ...tilled(), left: 1 } as Cell, water(sow('wheat'), by('Rowan')), water(sow('wheat'), by('Clover')), dry, water(dry, by('Rowan')), { is: 'ripe', crop: 'wheat' }, { is: 'ripe', crop: 'wheat' }, sow('potato')];
  const html = renderToStaticMarkup(<FieldPanel field={{ id: 'soil:0,0', plots: cells.map((cell, x) => plotOf(x, 0, cell)) }} />);
  expect(read(html)).toBe('|Wheat|1 waits for water|2|0|2|0|0|2|Potato|1 waits for water|1|0|0|0|0|0|2 bare, 1 of them growing over|Watered by Rowan and Clover|');
  // Dark: the stages that none are at.
  expect(html.match(/title="[^"]+" class="[^"]*brightness/g)).toHaveLength(3 + 5);
  expect(html).toContain('title="2 growing"');
});
