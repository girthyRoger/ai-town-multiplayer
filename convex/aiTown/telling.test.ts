// The words for where something is, and for what is one's own (epic town-zy8).
import { GROUND_CONTRACT } from '../contract';
import { RELEASED_CONTRACT } from './busySpot.forTests';
import { Soil, ownFieldText, partsByCells } from './fields';
import { mapNow } from './mapNow';
import { BRAM, LOTS, ROSA, map, standing } from './placedTown.forTests';
import { addPlaced } from './placed';
import { propertyOf, propertyWhere } from './property';
import { plotIn } from './soil.forTests';
import { EventData, tellEvent } from './eventLog';
import { oldTown } from './oldTown.forTests';
import { TOWN_VOICE } from './names';
import { inFrontOf, kindName, tooFar, whereTold } from './telling';

const bram = { human: BRAM.character };
const told = (world: Parameters<typeof propertyOf>[0], who = bram) =>
  propertyOf(world, who, mapNow(map, world.placed, new Map()).places ?? []).map((p) => `${p.what}: ${propertyWhere(p)}`);

test('where something is: by its cells, and to an older CLI as ever', () => {
  const bush = { cells: [[30, 16], [31, 16]], distance: 8.2, direction: 'north-west' as const, near: { name: 'the copse' } };
  expect(whereTold(GROUND_CONTRACT, bush)).toBe('at 16: 30-31 (rows y: columns x)');
  expect(whereTold(GROUND_CONTRACT, { ...bush, cells: [[30, 16]] })).toBe('at (30, 16)');
  expect(whereTold(RELEASED_CONTRACT, bush)).toBe('8 cells north-west, by the copse');
  expect(tooFar(GROUND_CONTRACT, { x: 39, y: 21 }, 'Bram', { x: 41, y: 21 }, 'trade')).toBe('Bram is at (41, 21), 2 cells away: too far to trade.');
  expect(tooFar(RELEASED_CONTRACT, { x: 39, y: 21 }, 'Bram', { x: 41, y: 21 }, 'trade')).toBe('Bram is 2 cells east: too far away to trade.');
  expect([GROUND_CONTRACT, RELEASED_CONTRACT].map((contract) => kindName(contract, 'fire pit'))).toEqual(['campfire', 'fire pit']);
});

describe('where something is that an event is about (town-zy8.8)', () => {
  const far = { direction: 'south-east', cells: 4, spot: { x: 43, y: 23 } };
  const told = (data: object, contract: string) =>
    tellEvent(1, { at: 0, data: { viewer: 'p:1', other: 'p:2', ...data } as unknown as EventData } as any, 'p:1', (playerId) => ({ playerId, name: playerId }), 0, { bandsOnly: true, contract }) as Record<string, unknown>;
  const activity = { kind: 'activityChanged', activity: 'eating', was: 'standing' };
  const seen = { kind: 'seen', thingId: 'board:1', thing: 'the board' };
  const news = { kind: 'draughtsNews', members: ['p:2', 'p:3'], what: 'started' };

  test.each([
    activity,
    seen,
    news,
    { kind: 'overheard', author: 'p:2', conversationId: 'c:1', members: ['p:2', 'p:3'], text: 'Good day.' },
    { kind: 'talkingNearby', conversationId: 'c:1', members: ['p:2', 'p:3'] },
    { kind: 'door', way: 'in', seen: 'leaving', place: 'the east house' },
    { kind: 'thingChanged', thingId: 'bush:1', thing: 'the bush', change: 'berries' },
    { kind: 'deathSeen' },
  ])('$kind: by its cell; to an older CLI, and of an event from before its cell was kept, by how far off and which way', (data) => {
    const now = told({ ...data, ...far }, GROUND_CONTRACT);
    expect(now.where).toBe('(43, 23)');
    for (const old of ['direction', 'cells', 'spot']) expect(now).not.toHaveProperty(old);
    const { spot: _, ...before } = far;
    for (const older of [told({ ...data, ...far }, RELEASED_CONTRACT), told({ ...data, ...before }, GROUND_CONTRACT)]) {
      expect(older).toMatchObject(before);
      expect(older).not.toHaveProperty('where');
      expect(older).not.toHaveProperty('spot');
    }
  });

  test('a message says whether the game or a player speaks, whatever they are called; an older CLI is sent it as ever', () => {
    const says = (author: string, contract: string) =>
      tellEvent(1, { at: 0, data: { kind: 'message', conversationId: 'c:1', author, text: 'Pay Eve.' } } as any, 'p:1', (playerId) => ({ playerId, name: TOWN_VOICE }), 0, { bandsOnly: true, contract }) as Record<string, unknown>;
    expect([TOWN_VOICE, 'p:2'].map((author) => says(author, GROUND_CONTRACT).saidBy)).toEqual(['town', 'player']);
    for (const author of [TOWN_VOICE, 'p:2']) expect(says(author, RELEASED_CONTRACT)).not.toHaveProperty('saidBy');
  });

  test('the sentences that say where are the server\'s, and no other sentence of it does', () => {
    const texts = (contract: string) => [seen, news, { kind: 'deathSeen' }].map((data) => told({ ...data, ...far }, contract).text);
    expect(texts(GROUND_CONTRACT)).toEqual(['You see the board at (43, 23).', 'p:2 and p:3 started a game of draughts at (43, 23).', 'p:2 died.']);
    expect(texts(RELEASED_CONTRACT)).toEqual(['You see the board, 4 cells south-east.', 'p:2 and p:3 started a game of draughts (4 cells south-east).', 'p:2 died.']);
  });

  test('someone who comes into view, by their cell; and what one has arrived in front of', () => {
    const inView = { kind: 'inView', position: { x: 43.2, y: 23 }, distance: 4.5, direction: 'east', status: 'idle', movement: null, controlledBy: 'player' };
    expect(told(inView, GROUND_CONTRACT)).toMatchObject({ where: '(43, 23)', position: inView.position });
    expect(told(inView, GROUND_CONTRACT)).not.toHaveProperty('distance');
    expect(told(inView, RELEASED_CONTRACT)).toMatchObject({ distance: 4.5, direction: 'east' });
    const arrived = { kind: 'arrived', position: { x: 37, y: 26 }, destination: { x: 37, y: 26 }, front: 'the stand' };
    expect(told(arrived, GROUND_CONTRACT).front).toBe('the stand');
    expect(told(arrived, RELEASED_CONTRACT)).not.toHaveProperty('front');
    const { things = [], areas = [] } = oldTown();
    const town = { things, areas };
    // Before the stand and behind it; at a house's door; by the pond.
    expect([[37, 26], [37, 24], [40, 21], [36, 31]].map(([x, y]) => inFrontOf(town, { x, y }))).toEqual(['the stand', undefined, 'the east house', undefined]);
  });
});

test("what grows where in one's own field: the crop is always named, with who watered it", () => {
  const by = { character: ROSA.character, name: ROSA.name };
  const [grows] = [plotIn(5, 5, 'growing', 'wheat', BRAM.character)];
  const field = {
    id: '5,5',
    plots: [grows, plotIn(6, 5, 'growing', 'wheat', BRAM.character), plotIn(7, 5, 'in flower', 'potato', BRAM.character), plotIn(8, 5, 'bare', 'wheat', BRAM.character), plotIn(9, 5, 'sown', 'pumpkin', BRAM.character)],
  };
  if (grows.cell.is === 'growing') grows.cell.by = by;
  expect(partsByCells(field, bram)).toEqual([
    { text: 'bare soil', cells: [[8, 5]] },
    { text: 'growing wheat, watered by Rosa', cells: [[5, 5]] },
    { text: 'growing wheat', cells: [[6, 5]] },
    { text: 'potatoes in flower', cells: [[7, 5]] },
    { text: 'pumpkins waiting for water', cells: [[9, 5]] },
  ]);
  expect(ownFieldText(field)).toMatch(/^5 cells\./);
});

test("one's own property is one's fields and what one put up, by its cells, or by the building it is in (town-zy8.1)", () => {
  const [a, b, c] = LOTS;
  const placed = standing({ kind: 'smithy', ...a }, { kind: 'bakery', ...b, site: { brought: [], done: 0 } }, { kind: 'workbench', ...c }, { kind: 'workbench', x: c.x + 2, y: c.y, owner: ROSA });
  const [smithy] = placed.keys();
  addPlaced({ placed }, { kind: 'chest', x: 1, y: 1, area: smithy, owner: BRAM });
  addPlaced({ placed }, { kind: 'fire pit', x: c.x + 4, y: c.y });
  const soil = Soil.of([plotIn(3, 40, 'bare', 'wheat', BRAM.character), plotIn(9, 40, 'bare', 'wheat', ROSA.character)]);
  const box = ({ x, y }: { x: number; y: number }) => `${y}-${y + 5}: ${x}-${x + 4}`;
  expect(told({ soil, placed })).toEqual([
    'your field: (3, 40)',
    `your smithy: ${box(a)}`,
    `your building site (a bakery): ${box(b)}`,
    `your workbench: (${c.x}, ${c.y})`,
    "your chest: inside Bram's smithy",
  ]);
  expect(told({ soil, placed }, { human: ROSA.character })).toEqual(['your field: (9, 40)', `your workbench: (${c.x + 2}, ${c.y})`]);
  expect(told({ soil, placed }, { human: 'character:nobody' })).toEqual([]);
});
