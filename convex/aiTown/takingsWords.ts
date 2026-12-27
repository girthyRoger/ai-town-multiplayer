// What someone who was paid while they were away is told as they come back (takings.ts).
import { coinsText } from './chapter';
import { told } from './stacks';
import type { Takings } from './takings';

const WORDS: Record<Takings['for'], (coins: string, goods: string) => string> = {
  use: (coins) => `others paid you ${coins} for the use of what is yours.`,
  night: (coins) => `others paid you ${coins} for nights in your beds.`,
  sale: (coins, goods) => `you sold ${goods} for ${coins}.`,
  order: (coins, goods) => `others brought ${goods} that you asked for, and were paid ${coins} out of what you had set aside. The goods wait at your counter.`,
};
export const takingsText = ({ for: what, coins, goods = [] }: Takings) =>
  `While you were away, ${WORDS[what](coinsText(coins), goods.map((g) => told(g)).join(', '))}`;
