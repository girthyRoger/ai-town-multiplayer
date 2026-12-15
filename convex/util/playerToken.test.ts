import { generateToken, hashToken, round2, sameName, validatePlayerName } from './playerToken';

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
