import { PLACES } from '../../data/places';
import * as names from '../aiTown/names';
import { reservedNames } from '../aiTown/reservedNames';
import { MAX_NAME_LENGTH, generateToken, hashToken, round2, sameName, validatePlayerName } from './playerToken';

describe('generateToken', () => {
  test('is "tok_" followed by 32 random bytes in hex', () => {
    const token = generateToken();
    expect(token).toMatch(/^tok_[0-9a-f]{64}$/);
  });

  test('is different every time', () => {
    expect(generateToken()).not.toEqual(generateToken());
  });
});

describe('hashToken', () => {
  test('is the hex SHA-256 of the token', async () => {
    // echo -n abc | sha256sum
    expect(await hashToken('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  test('never equals the token itself', async () => {
    const token = generateToken();
    const hash = await hashToken(token);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain(token);
  });
});

describe('validatePlayerName', () => {
  test.each(['sam', 'Sam Smith', 'a', 'x_y-z 9', 'abcdefghijklmnopqrstuvwx'])(
    'accepts %p',
    (name) => {
      expect(validatePlayerName(name)).toBeNull();
    },
  );

  test.each(['Townsend', 'townie quit', 'Town-crier', 'a-', 'x -y', 'Old Town'])('accepts %p, which begins no command', (name) => {
    expect(validatePlayerName(name)).toBeNull();
  });

  // In what the server words, a name stands among the commands that it names (town-b4k).
  test.each(['town quit', 'Town Quit', 'TOWN  leave', 'town -', 'town', 'TOWN'])('rejects %p, which reads as a command', (name) => {
    expect(validatePlayerName(name)).toBe('Name must not be "town" or begin with "town ", as a command does');
  });

  test.each(['-', '--json', '-f', '-Sam'])('rejects %p, which reads as an option', (name) => {
    expect(validatePlayerName(name)).toBe('Name must not begin with "-", as an option of a command does');
  });

  test.each(['sam\n', 'sam\r\nquit', 'sam\u2028x', 'sam\tx', 'sam\u0000', 'sam\u001b[2J', 'sam\u007f', 'sam\u202ex', '`town quit`', '"sam"', '$(sam)', 'sam: x'])('rejects %p: no line break, control character or mark that a command is told by', (name) => {
    expect(validatePlayerName(name)).toMatch(/^Name may only contain/);
  });

  // A name of the game's own voice, or of what stands in the town, would have a player read as it (town-b4k).
  const RESERVED = /^Name must not be ".+", which is what the town itself calls someone or something$/;
  test.each(['The town', 'the town', 'THE  TOWN', 'The_town', 'the-town', 'A town', 'someone', 'You', 'Nobody', 'No one', 'The host', 'Smithy', 'a smithy', 'Campfire', 'Forge', 'The Public House', 'Board', 'Counter', 'Building site'])('rejects %p, which the game is told by, or a place or a thing', (name) => {
    expect(validatePlayerName(name)).toMatch(RESERVED);
  });
  // Whoever adds a word that the game goes by to names.ts has it refused here: a string there, or an entry of a list of them.
  test('every word that names.ts has for the game or for someone is refused', () => {
    const words = Object.values(names).flatMap((word): string[] => (typeof word === 'string' ? [word] : Array.isArray(word) ? word : []));
    expect(words).toEqual(expect.arrayContaining([names.TOWN_VOICE, names.SOMEONE, 'you']));
    for (const word of [...words, ...PLACES.map((p) => p.name)].filter((w) => w.length <= MAX_NAME_LENGTH)) expect([word, validatePlayerName(word)]).toEqual([word, expect.stringMatching(RESERVED)]);
  });
  test('goods are not among them, and a name may have such a word in it', () => {
    expect(['wheat', 'copper', 'berries'].filter((goods) => reservedNames().has(goods))).toEqual([]);
    for (const name of ['Copper', 'Berry', 'Old Smithy', 'Boardman', 'Youssef', 'Mr Mill', 'Theo']) expect(validatePlayerName(name)).toBeNull();
  });

  test.each(['', 'abcdefghijklmnopqrstuvwxy', 'bob!', 'émile', ' sam', 'sam ', '   ', 'a\nb'])(
    'rejects %p',
    (name) => {
      expect(validatePlayerName(name)).not.toBeNull();
    },
  );
});

describe('helpers', () => {
  test('sameName ignores case', () => {
    expect(sameName('Lucky', 'lUCKY')).toBe(true);
    expect(sameName('Lucky', 'Lucy')).toBe(false);
  });

  test('round2 rounds to two decimals', () => {
    expect(round2(1.23456)).toBe(1.23);
    expect(round2(7)).toBe(7);
  });
});
