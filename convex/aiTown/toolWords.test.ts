// What a tool does, in words, by the numbers of the game's tables.
import { toolDoes, toolGot } from './toolWords';
import { TOOLS } from './tools';

test('every tool says what it does, and how much faster it is or that the work takes one', () => {
  expect(Object.fromEntries(Object.keys(TOOLS).map((kind) => [kind, toolDoes(kind)]))).toEqual({
    'wooden axe': 'cuts down trees 25% faster than bare hands',
    'copper axe': 'cuts down trees 50% faster than bare hands',
    'iron axe': 'cuts down trees twice as fast as bare hands',
    'wooden hoe': 'tills soil 25% faster than bare hands',
    'copper hoe': 'tills soil 50% faster than bare hands',
    'iron hoe': 'tills soil twice as fast as bare hands',
    'wooden rod': 'catches fish 25% faster than bare hands',
    'copper rod': 'catches fish 50% faster than bare hands',
    'iron rod': 'catches fish twice as fast as bare hands',
    'copper watering can': 'waters fields 50% faster than bare hands, and one bucket waters 10 cells instead of 5',
    'iron watering can': 'waters fields twice as fast as bare hands, and one bucket waters 15 cells instead of 5',
    'wooden pickaxe': 'mines copper rocks, which takes a pickaxe, and is too soft for iron rocks',
    'copper pickaxe': 'mines copper rocks and iron rocks, 20% faster than a wooden pickaxe',
    'iron pickaxe': 'mines copper rocks and iron rocks, 60% faster than a wooden pickaxe',
    mallet: 'does most building, makes furniture and forges metal, which all take a hammer',
    'copper hammer': 'does most building, makes furniture and forges metal, 20% faster than a mallet',
    'iron hammer': 'does most building, makes furniture and forges metal, 60% faster than a mallet',
    'copper knife': 'guts raw fish, so that it keeps longer',
    'iron knife': 'guts raw fish, so that it keeps longer, 33% faster than a copper knife',
  });
});

test('whoever gets one is told what it does where it is now', () => {
  expect(toolGot('copper axe', 'belt')).toBe('With it you cut down trees 50% faster than with bare hands. It wears with use.');
  expect(toolGot('copper axe', 'arms')).toBe('It does nothing there. On your belt it cuts down trees 50% faster than bare hands. It wears with use.');
  expect(toolGot('iron hammer', 'belt')).toBe('With it you can do most building, make furniture and forge metal, 60% faster than with a mallet. It wears with use.');
});
