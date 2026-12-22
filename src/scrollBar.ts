import type { CSSProperties } from 'react';
import { artUrl } from './art.ts';

const image = (name: string) => `url(${artUrl(`/ai-town/assets/tiny/ui/${name}.png`)})`;

/** The scroll bar's art, for the style of an element of class `town-scroll` (src/index.css). */
export const SCROLL_BAR = {
  '--scroll-track': image('scroll-track'),
  '--scroll-handle': image('scroll-handle'),
} as CSSProperties;
