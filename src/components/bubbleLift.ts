// The bubbles above a character's head, one over the other, so that they hide neither each other nor those of someone
// beside them (town-eno.25). In px above the head, for the bottom of each; that of eating is always right on it.
const BUBBLE = 16;
const CLOUD = 30;
/** One bubble over another: the tail of the upper one touches the lower. */
const OVER = 15;

/** How high the bubble of speech or thought is, and an emoji: above whatever bubbles there are. */
export const bubbleLift = ({ talks, eats, hungry }: { talks: boolean; eats: boolean; hungry: boolean }) => ({
  talk: eats ? OVER : 0,
  emoji: 1 + (talks && eats ? OVER + BUBBLE : talks || eats ? BUBBLE : hungry ? CLOUD : 0),
});
