// What someone who was paid is told (takings.ts), as they come back or while they are there; and who has coins back.
import { coinsText } from './chapter';
import { capital } from './names';
import { told } from './stacks';
import type { Takings } from './takings';

const WORDS: Record<Takings['for'], (coins: string, goods: string) => string> = {
  use: (coins) => `others paid you ${coins} for the use of what is yours.`,
  night: (coins) => `others paid you ${coins} for nights under your roof.`,
  sale: (coins, goods) => `you sold ${goods} for ${coins}.`,
  order: (coins, goods) => `others brought ${goods} that you asked for, and were paid ${coins} out of what you had set aside. The goods wait at your counter.`,
  refund: (coins) => `what you had paid to use is no longer let, and you have ${coins} back.`,
};
/** `there`: they were in the town then. */
export function takingsText({ for: what, coins, goods = [], there }: Takings & { there?: true }) {
  const text = WORDS[what](coinsText(coins), goods.map((g) => told(g)).join(', '));
  return there || what === 'refund' ? capital(text) : `While you were away, ${text}`;
}
