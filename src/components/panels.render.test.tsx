// What the panels say (epics town-p59, town-beo, town-8lk.40), as the page is drawn from what the server sends.
import { jest } from '@jest/globals';
import { renderToStaticMarkup } from 'react-dom/server';
import { BUILDS } from '../../convex/aiTown/builds';
import type { Placed } from '../../convex/aiTown/placed';
import { person, placedTown, standing } from '../../convex/aiTown/placedTown.forTests';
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
  expect(read(panel(game, 'fire-pit:3,3'))).toContain('|Out|');
  expect(read(panel(game, 'fire-pit:6,3'))).toContain('|Burning|');
});

test('a building site shows whose it is, what was brought and how much is worked in, and not what it takes', () => {
  const site = { brought: [{ kind: 'plank', count: 40 }, { kind: 'nails', count: 7 }], done: 25 };
  const game = gameOf([], { placed: standing({ kind: 'bakery', x: 3, y: 3, site }) });
  const html = panel(game, 'bakery:3,3');
  expect(read(html)).toBe('|Owner|Bram|A bakery|The frame is up|Brought|40|7|25 worked in|');
  expect(pictures(html)).toEqual(['plank', 'nails']);
  for (const takes of Object.values(BUILDS.bakery.takes)) expect(html).not.toMatch(new RegExp(`\\b${takes}\\b`));
});

test("a campfire that is being built is nobody's", () => {
  const game = gameOf([], { placed: standing({ kind: 'fire pit', x: 3, y: 3, owner: undefined, site: { brought: [], done: 0 } }) });
  expect(read(panel(game, 'fire-pit:3,3'))).toBe('|A campfire|Being built|Brought|Nothing yet.|');
});

test('a building shows whose it is and how it is doing, and one that nobody has is abandoned', () => {
  const placed = standing({ kind: 'smithy', x: 3, y: 3 }, { kind: 'smithy', x: 10, y: 3 }, { kind: 'mill', x: 17, y: 3 }, { kind: 'workbench', x: 24, y: 3 });
  const { owner: _, ...abandoned } = placed.get('mill:17,3')!;
  placed.set('mill:17,3', abandoned as Placed);
  const game = gameOf([], { placed });
  game.world.things.set('smithy:10,3', { id: 'smithy:10,3', wear: 100 });
  expect(read(panel(game, 'smithy:3,3'))).toBe("|Owner|Bram|Bram's smithy|Standing|");
  expect(read(panel(game, 'smithy:10,3'))).toBe("|Owner|Bram|Bram's second smithy|Worn out|");
  expect(read(panel(game, 'mill:17,3'))).toBe('|Owner|Nobody|An abandoned mill|Abandoned|Anyone may take it down|');
  expect(read(panel(game, 'workbench:24,3'))).toBe('|Owner|Bram|Standing|Anyone can make tools here|');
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
