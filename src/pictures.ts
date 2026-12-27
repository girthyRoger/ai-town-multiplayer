import { WORKBENCH } from '../convex/aiTown/builds';
import { SAW_BENCH } from '../convex/aiTown/fittings';
import { CropStage } from '../convex/aiTown/soil';
import { WATER } from '../convex/aiTown/stacks';

// Which of the page's pictures (data/art/manifest.json, `ui.images`) shows what.

/**
 * The picture of a kind of goods: named as the kind is, so a new kind needs only its picture in the manifest, and one
 * of it `-stale` if it spoils. Until it has them it is drawn as a plain marker.
 */
export const goodsPicture = (kind: string, stale = false) => (kind === WATER ? 'bucket' : kind.replaceAll(' ', '-') + (stale ? '-stale' : ''));

/** How big it is, px: a bucket is cut to its own pixels, as it hangs from a hand. */
export const goodsSize = (kind: string) => (kind === WATER ? { w: 7, h: 9 } : { w: 16, h: 16 });

/** How a building is drawn: as its site is worked on, standing, and once it is abandoned. */
export type BuildingStage = 'marked' | 'frame' | 'walls' | 'standing' | 'overgrown';

/** The picture of a building, named as its kind is. Each is as big as the building's cells, so it is drawn from the top left one. */
export const buildingPicture = (kind: string, stage: BuildingStage) => kind.replaceAll(' ', '-') + (stage === 'standing' ? '' : `-${stage}`);

/**
 * The pictures of what players put up that is no building and always looks the same, and where each is drawn: px from the top
 * left of its cell. The map has nothing where they stand (components/Placed.tsx).
 */
export const THING_PICTURES: Record<string, { name: string; x: number; y: number; w: number; h: number }> = {
  [WORKBENCH]: { name: 'workbench', x: 0, y: -2, w: 16, h: 18 },
  // Under a sawmill's roof, which is drawn without it.
  [SAW_BENCH]: { name: 'saw-bench', x: 0, y: 1, w: 17, h: 15 },
};

/** A crop's picture: 16x16 ones side by side, and which of them, from 0, shows each of its stages. */
export type CropPicture = { name: string; shows: Partial<Record<CropStage, number>> };
// Another crop is a row here, with every stage of its row in CROPS.
export const CROP_PICTURES: Record<string, CropPicture> = {
  wheat: { name: 'wheat-crop', shows: { sown: 0, sprouting: 1, growing: 2, 'tall and green': 3, 'turning gold': 4, ripe: 5 } },
  // The pack's second is a seed as the first is, and it has none in flower.
  potato: { name: 'potato-crop', shows: { sown: 0, sprouting: 2, growing: 3, bushy: 4, 'in flower': 4, ripe: 5 } },
  // The pack's second is empty.
  pumpkin: { name: 'pumpkin-crop', shows: { sown: 0, sprouting: 2, spreading: 3, 'in flower': 4, ripe: 5 } },
};
