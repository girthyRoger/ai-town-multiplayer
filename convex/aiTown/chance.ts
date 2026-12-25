// Chance that comes out the same wherever it is worked out (town-8lk.1). The engine's steps and the player API's
// replay of a command must come to the same, so the player API draws a number once, the seed, and sends it with the
// command; what chance decides of it is worked out from that, and leaves the seed for the next.

/** A number from 0 up to 1 out of a seed, and the seed after it (mulberry32). */
export function chance(seed: number): { value: number; seed: number } {
  const next = (seed + 0x6d2b79f5) >>> 0;
  let t = Math.imul(next ^ (next >>> 15), next | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return { value: ((t ^ (t >>> 14)) >>> 0) / 2 ** 32, seed: next };
}

/** A seed, of a number from 0 up to 1. */
export const seedOf = (random: number) => Math.floor(random * 2 ** 32);

/** A whole number from `least` to `most`, each as likely, out of a seed. */
export const wholeFrom = (seed: number, { least, most }: { least: number; most: number }) => least + Math.floor(chance(seed).value * (most - least + 1));
