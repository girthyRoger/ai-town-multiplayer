// The visiting merchant and the treats in words (town-3fb.18). Never what a treat is good for: only what is done with it, and, of one that
// was had, what it did.
import type { NoHands } from './command';
import type { BuyTreatPlan, GivePlan, PourPlan } from './merchantCommands';
import { cellText } from './cells';
import { coinsText } from './chapter';
import type { Merchant, TreatWare } from './merchant';
import { MERCHANT_NAME } from './merchantPlace';
import { aThing, capital, listNames } from './names';
import { PUBLIC_HOUSE } from './publicHouse';
import { beltFull, full, oneKind } from './refusals';
import { POT_OF_TEA, TREATS, WRAPPED_GIFT, isStaple } from './treats';
import { some, told as toldOf } from './stacks';
import type { Point } from '../util/types';

type No<Plan> = Plan & { ok: false };

/** What those in the town are told of a visit: that it begins, that they can buy, and, as night falls, until when. */
export type MerchantTold = { what: 'coming' } | { what: 'selling' | 'night'; spot: Point; /** What they have besides treats, as much of it as anyone wants. */ also?: string[] };
export function merchantText(told: MerchantTold): string {
  switch (told.what) {
    case 'coming':
      return `${MERCHANT_NAME}, a visiting merchant, is coming into the town by the road from the west, with a loaded horse. They stop in front of ${PUBLIC_HOUSE}, stay the night, and leave in the morning.`;
    case 'selling':
      return `${MERCHANT_NAME} the merchant has stopped at ${cellText(told.spot)}, and sells ${listNames(Object.keys(TREATS).map(some))}, which nobody in the town can make: next to them, town buy <what> buys one.${told.also?.length ? ` They have ${listNames(told.also.map(some))} too, and sell as much of it as you can carry: town buy ${told.also[0]} <count>.` : ''} They leave in the morning.`;
    case 'night':
      return `${MERCHANT_NAME} the merchant is still at ${cellText(told.spot)}, and leaves in the morning.`;
  }
}
export const PLAYS_TEXT = `${MERCHANT_NAME} the merchant sits by the horse and plays the flute.`;

/** When they come next, as whoever comes too late is told, and the board says. */
export const nextText = (next: number | undefined) => (next === undefined ? `${MERCHANT_NAME} the merchant comes no more in this chapter.` : `${MERCHANT_NAME} the merchant comes next on day ${next}.`);

const wareText = ({ kind, price, left }: TreatWare) => `${kind}, ${left ? `${coinsText(price)}${isStaple(kind) ? ' each' : ''} (${left} left)` : 'sold out'}`;
/** What nobody is held to one of, if they have brought any. */
const butFor = (wares: TreatWare[]) => wares.filter((w) => isStaple(w.kind)).map((w) => `, but for ${w.kind}: town buy ${w.kind} <count> buys as much as you can carry`).join('');
/** What is told of the merchant to whoever looks: next to them, what they sell. */
export function standingText(merchant: Merchant, character: string | undefined): string {
  const { wares } = merchant.visit!;
  const had = wares.filter((w) => character !== undefined && !isStaple(w.kind) && w.buyers.includes(character)).map((w) => w.kind);
  return `${MERCHANT_NAME} sells: ${wares.map(wareText).join('; ')}. Nobody can buy more than one of each on a visit${butFor(wares)}.${had.length ? ` You have bought ${listNames(had.map(aThing))}.` : ''}`;
}

export function buyTreatRefusal(plan: No<Exclude<BuyTreatPlan, { reason: NoHands }>>): string {
  switch (plan.reason) {
    case 'notHere':
      return `${MERCHANT_NAME} the merchant is not in the town. ${nextText(plan.next)}`;
    case 'walking':
      return `${MERCHANT_NAME} the merchant is on the way${plan.leaving ? ` out of the town, and sells nothing any more. ${nextText(plan.next)}` : ', and sells once they have stopped.'}`;
    case 'notNear':
      return `${MERCHANT_NAME} the merchant is not within reach: they are at ${cellText(plan.at)}. town move merchant walks there.`;
    case 'soldOut':
      return `${MERCHANT_NAME} has no ${plan.kind} left. ${nextText(plan.next)}`;
    case 'had':
      return `You have bought ${aThing(plan.kind)} on this visit, and nobody can buy more than one of each.`;
    case 'dearer':
      return `${capital(aThing(plan.kind))} costs ${coinsText(plan.price)} now.`;
    case 'tooMany':
      return plan.holds ? `You can carry only ${plan.there} more ${some(plan.kind)}.` : `${MERCHANT_NAME} has only ${toldOf({ kind: plan.kind, count: plan.there })} left.`;
    case 'coins':
      if (isStaple(plan.kind)) return `${toldOf(plan)} ${plan.count === 1 ? 'costs' : 'cost'} ${coinsText(plan.price * plan.count)}, and you have ${coinsText(plan.coins)}.`;
      return `${capital(aThing(plan.kind))} costs ${coinsText(plan.price)}, and you have ${coinsText(plan.coins)}.`;
    case 'otherKind':
      return oneKind(plan.holding);
    case 'full':
      return full(plan.holding);
    case 'beltFull':
      return beltFull(plan.holding);
  }
}
/** What is done with each, said as it is bought. */
const USES: Record<(typeof TREATS)[string]['does'], (kind: string) => string> = {
  eat: (kind) => `town eat ${kind} eats it.`,
  pour: () => 'In a conversation, town pour tea pours it for all of you.',
  give: () => 'You can\'t open it yourself: next to somebody, town give <name> gives it to them.',
};
export const useText = (kind: string) => USES[TREATS[kind].does](kind);
export const boughtTreatText = ({ kind, price, count }: BuyTreatPlan & { ok: true }) => isStaple(kind) ? `You bought ${toldOf({ kind, count })} from ${MERCHANT_NAME} for ${coinsText(price * count)}.` : `You bought ${aThing(kind)} from ${MERCHANT_NAME} for ${coinsText(price)}. ${useText(kind)}`;

export function pourRefusal(plan: No<Exclude<PourPlan, { reason: NoHands }>>): string {
  switch (plan.reason) {
    case 'noTea':
      return `You're not carrying ${aThing(POT_OF_TEA)}.`;
    case 'alone':
      return 'Tea is poured in a conversation, for those you talk with. You are in none.';
  }
}
export const pouredText = (names: string[]) => `You pour the tea for ${listNames(names)} and yourself. The pot is empty.`;

export function giveRefusal(plan: No<Exclude<GivePlan, { reason: NoHands }>>, name: string): string {
  switch (plan.reason) {
    case 'noGift':
      return `You're not carrying ${aThing(WRAPPED_GIFT)}. Anything else changes hands with town trade.`;
    case 'gone':
      return `${name} is not in the town any more.`;
    case 'cannot':
      return `${name} can't be given anything.`;
    case 'theyAreOut':
      return `${name} is asleep.`;
    case 'apart':
      return `${name} is not within reach.`;
  }
}
export const gaveText = (name: string) => `You give ${name} the wrapped gift, and they open it.`;

// What someone is told of a treat they shared: poured tea, a gift given or got.
export type TreatTold = { what: 'tea'; /** The others. */ with: string[]; /** Who poured, if not they. */ by?: string } | { what: 'gave' | 'got'; with: string[] };
export function treatText(told: TreatTold): string {
  const others = listNames(told.with);
  if (told.what === 'tea') {
    const rest = told.with.filter((name) => name !== told.by);
    return told.by ? `${told.by} poured a pot of tea for you${rest.length ? `, ${listNames(rest)}` : ''} and themselves, and you drank it together.` : `You drank the tea together with ${others}.`;
  }
  return told.what === 'gave' ? `${others} opened the wrapped gift you gave them.` : `${others} gave you a wrapped gift, and you opened it.`;
}
/** Of a treat that does no more than one that is still felt. */
export const UNDER_TEXT = 'Of treats only the strongest you still feel counts, and this one adds nothing to it.';
