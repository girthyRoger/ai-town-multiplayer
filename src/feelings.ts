import { A_LOT_FROM, FEELINGS, type FeelingKind, type FeelingView } from '../convex/aiTown/mood.ts';

/**
 * A feeling as a spectator reads it. The server words feelings for the player who has them; on the
 * page they are someone else's: "Malnourished: lowers their mood a lot, while they are starving."
 */
export function feelingAboutThem({ cause, effect, lasts }: FeelingView): string {
  const text = `${cause.charAt(0).toUpperCase()}${cause.slice(1)}: ${effect}, ${lasts}.`;
  return text.replace(/\byour\b/g, 'their').replace(/\byou are\b/g, 'they are');
}

/** A feeling on the sheet, in a word or two (the user's choice of 24 Dec 2026); a new kind needs its own here. */
export const FEELING_LABELS: Record<FeelingKind, string> = {
  sleptOnGround: 'Slept on ground',
  malnourished: 'Starving',
  freezing: 'Freezing',
  cold: 'Cold',
  ill: 'Ill',
  veryIll: 'Very ill',
  gravelyIll: 'Gravely ill',
  collapsed: 'Collapsed',
  rescued: 'Looked after',
  helped: 'Helped someone',
  veryLonely: 'Very lonely',
  lonely: 'Lonely',
  goodTalk: 'Good talk',
  sleptInBed: 'Slept in bed',
  sleptByFire: 'Slept by a fire',
  plainHome: 'Plain home',
  comfortableHome: 'Comfortable home',
  fineHome: 'Fine home',
  ateBread: 'Ate bread',
  ateCookedFish: 'Ate cooked fish',
  ateBakedPotato: 'Ate baked potato',
  atePumpkinSoup: 'Ate pumpkin soup',
  ateFishTacos: 'Ate fish tacos',
  ateFishStew: 'Ate fish stew',
  ateBlueberryMuffin: 'Ate blueberry muffin',
  atePumpkinPie: 'Ate pumpkin pie',
  ateBeanHotpot: 'Ate bean hotpot',
  atePickledCabbage: 'Ate pickled cabbage',
  wellFed: 'Well fed',
  wonAtDraughts: 'Won at draughts',
  lostAtDraughts: 'Lost at draughts',
  sharedMeal: 'Shared a meal',
  ateRockCandy: 'Ate rock candy',
  ateLollipop: 'Ate a lollipop',
  ateChocolate: 'Ate chocolate',
  ateCandyCane: 'Ate a candy cane',
  sharedTea: 'Shared tea',
  gaveGift: 'Gave a gift',
  gotGift: 'Got a gift',
};

/** Its mark: plus or minus, two of them when it moves their mood a lot. */
export function feelingMark(kind: FeelingKind): { sign: 'plus' | 'minus'; times: 1 | 2 } {
  const { strength } = FEELINGS[kind];
  return { sign: strength < 0 ? 'minus' : 'plus', times: Math.abs(strength) >= A_LOT_FROM ? 2 : 1 };
}
