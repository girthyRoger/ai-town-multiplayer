// What someone who was paid while they were away is told as they come back (takings.ts); and, there or away, who has coins back.
import { coinsText } from './chapter';
import { told } from './stacks';
import type { Takings } from './takings';

const AWAY = 'While you were away,';
const WORDS: Record<Takings['for'], (coins: string, goods: string) => string> = {
  use: (coins) => `${AWAY} others paid you ${coins} for the use of what is yours.`,
  night: (coins) => `${AWAY} others paid you ${coins} for nights in your beds.`,
  sale: (coins, goods) => `${AWAY} you sold ${goods} for ${coins}.`,
  order: (coins, goods) => `${AWAY} others brought ${goods} that you asked for, and were paid ${coins} out of what you had set aside. The goods wait at your counter.`,
  refund: (coins) => `What you had paid to use today was taken down, and you have ${coins} back.`,
};
export const takingsText = ({ for: what, coins, goods = [] }: Takings) =>
  WORDS[what](coinsText(coins), goods.map((g) => told(g)).join(', '));
