// Social (town-a4x.1): a second need beside hunger, for CLI players only. It runs down from 100 to
// 0 over SOCIAL_DRAIN_MS of game time, fainted or not, and fills by SOCIAL_PER_MESSAGE for each
// message a player sends and each they receive as a member of their own conversation (not lines
// overheard, nor the town's own messages). Same bands as hunger (needs.ts): lonely at 50, very
// lonely at 25, better at 60 and 35. Nothing happens at 0. A new character starts somewhere
// between 60 and 100, so players don't all get lonely at once.
import { Infer, v } from 'convex/values';
import { NEEDS, levelOf, levelValidator, nextLevel, storedLevel } from './needs';

export const SOCIAL_DRAIN_MS = NEEDS.social.drainMs;
export const SOCIAL_PER_MESSAGE = 8;
export const SOCIAL_START_MIN = 60;
export const SOCIAL_START_MAX = 100;

export const socialValidator = v.object({ value: v.number(), level: levelValidator });
export type Social = Infer<typeof socialValidator>;

export const SOCIAL_WORDS = NEEDS.social.words as readonly ['fine', 'lonely', 'very lonely'];
export type SocialState = (typeof SOCIAL_WORDS)[number];

export const socialState = (social: Social): SocialState => SOCIAL_WORDS[storedLevel(social)];

/** A new character's meter: anywhere from 60 to 100. */
export function startingSocial(random = Math.random): Social {
  const value = SOCIAL_START_MIN + random() * (SOCIAL_START_MAX - SOCIAL_START_MIN);
  return { value, level: levelOf(value) };
}

/** Set by a host: the band its value gives, without history. */
export const setSocialTo = (value: number): Social => {
  const v = Math.min(100, Math.max(0, value));
  return { value: v, level: levelOf(v) };
};

/** One message sent or received in the player's own conversation. */
export function creditMessage(social: Social): void {
  social.value = Math.min(100, social.value + SOCIAL_PER_MESSAGE);
  social.level = nextLevel(storedLevel(social), social.value);
}

/** What the player is told when social gets worse (only on the way down). */
export const SOCIAL_TEXT: Record<'lonely' | 'very lonely', string> = {
  lonely: "You feel lonely: you haven't talked with anyone for a while.",
  'very lonely': "You feel very lonely: you haven't talked with anyone for a long while.",
};
