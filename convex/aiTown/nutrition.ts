// What a meal does for the body of who eats it (body.ts): by themselves (player.ts) or fed by someone (feeding.ts). It fills them as far as
// their stomach lets it, and covers the nutrients that it carries (nutrients.ts).
import { Body, digests, nourished } from './body';
import { FOODS } from './foods';
import { type Meter, fill } from './needs';
import { carriedBy } from './nutrients';

/** They have eaten one of a food. What they had before is not changed in place: in the player API's replay it is the saved world's. */
export function takeMeal(who: { hunger?: { value?: number }; body?: Body }, food: string) {
  who.hunger = { ...who.hunger };
  fill(who.hunger as Meter, (FOODS[food]?.fills ?? 0) * digests(who));
  if (who.body) who.body = nourished(who.body, carriedBy(food) ?? []);
}
