import { Infer, ObjectType, v } from 'convex/values';
import type { Point } from '../util/types';
import { DOOR, ThingDef, ThingState, thingDef } from './things';
import { treesInTheWay } from './gap';
import { mapNow } from './mapNow';
import type { Placed } from './placed';

// `layer[position.x][position.y]` is the tileIndex or -1 if empty.
const tileLayer = v.array(v.array(v.number()));
export type TileLayer = Infer<typeof tileLayer>;

const animatedSprite = {
  x: v.number(),
  y: v.number(),
  w: v.number(),
  h: v.number(),
  layer: v.number(),
  sheet: v.string(),
  animation: v.string(),
};
export type AnimatedSprite = ObjectType<typeof animatedSprite>;

// A named place on the map (Vision, town-lx6.1), generated into data/places.ts.
// cells are [x, y] pairs; height and blocksSight come from its tiles or sprite.
const place = {
  id: v.string(),
  name: v.string(),
  classId: v.string(),
  description: v.string(),
  height: v.number(),
  blocksSight: v.boolean(),
  cells: v.array(v.array(v.number())),
};
export type Place = ObjectType<typeof place>;

// An area besides the town itself (town-4rn.4, areas.ts): a room inside a building, a pocket of
// the same grid. rect: x0, y0, x1, y1. void: the colour the page draws around it.
const area = {
  id: v.string(),
  name: v.string(),
  rect: v.array(v.number()),
  void: v.optional(v.string()),
};
export type AreaDef = ObjectType<typeof area>;

export const serializedWorldMap = {
  width: v.number(),
  height: v.number(),

  tileSetUrl: v.string(),
  //  Width & height of tileset image, px.
  tileSetDimX: v.number(),
  tileSetDimY: v.number(),

  // Tile size in pixels (assume square)
  tileDim: v.number(),
  bgTiles: v.array(v.array(v.array(v.number()))),
  objectTiles: v.array(tileLayer),
  animatedSprites: v.array(v.object(animatedSprite)),
  // Optional so worlds created before Vision still load; map:refresh adds them.
  places: v.optional(v.array(v.object(place))),
  // Things players act on (town-3xm.2); optional so worlds created before them still load.
  things: v.optional(v.array(thingDef)),
  // The rooms, and how wide the town itself is (the rest of the grid holds the rooms); optional
  // so worlds created before rooms still load: no rooms, and the town is the whole grid.
  areas: v.optional(v.array(v.object(area))),
  townWidth: v.optional(v.number()),
};
export type SerializedWorldMap = ObjectType<typeof serializedWorldMap>;

/** The map as it is now (mapNow.ts): with what is placed on it, and its felled trees open. */
export class WorldMap {
  /** The map without either, which is what is saved. */
  private committed: SerializedWorldMap;
  width: number;
  height: number;

  tileSetUrl: string;
  tileSetDimX: number;
  tileSetDimY: number;

  tileDim: number;

  bgTiles: TileLayer[];
  objectTiles: TileLayer[];
  animatedSprites: AnimatedSprite[];
  places: Place[];
  things: ThingDef[];
  areas: AreaDef[];
  townWidth: number;
  /** The trees that would be in the way of what players have put up: while felled, they do not grow back (trees.ts). */
  heldTrees: ReadonlySet<string> = new Set();
  /** Whether a thing, by its id, stands in a room, where food keeps longer (stacks.ts). */
  readonly isIndoors = (id: string) => this.inRooms.has(id);
  private inRooms: ReadonlySet<string> = new Set();
  /**
   * Whether someone at a spot is in the doorway of a room: on the way out, or on the cell just inside it. All who come and go
   * pass there, so whoever is there is in nobody's way (movement.ts).
   */
  readonly isInDoorway = ({ x, y }: Point) => this.doorways.has(`${Math.round(x)},${Math.round(y)}`);
  private doorways: ReadonlySet<string> = new Set();

  constructor(serialized: SerializedWorldMap) {
    this.committed = serialized;
    this.width = serialized.width;
    this.height = serialized.height;
    this.tileSetUrl = serialized.tileSetUrl;
    this.tileSetDimX = serialized.tileSetDimX;
    this.tileSetDimY = serialized.tileSetDimY;
    this.tileDim = serialized.tileDim;
    this.bgTiles = serialized.bgTiles;
    this.objectTiles = serialized.objectTiles;
    this.animatedSprites = serialized.animatedSprites;
    this.places = serialized.places ?? [];
    this.things = serialized.things ?? [];
    this.areas = serialized.areas ?? [];
    this.townWidth = serialized.townWidth ?? serialized.width;
  }

  /** As what is placed and the states of things are now, and with the merchant standing at `visitor`. Whoever stands in the way is another matter: `Game.rejoin`. */
  rejoin(placed: ReadonlyMap<string, Placed>, states: Map<string, ThingState>, visitor?: Point) {
    const { width, bgTiles, objectTiles, places = [], things = [], areas = [] } = mapNow(this.committed, placed, states, visitor);
    Object.assign(this, { width, bgTiles, objectTiles, places, things, areas });
    this.heldTrees = treesInTheWay(this.committed.things ?? [], placed);
    this.inRooms = new Set(things.filter((t) => t.area !== undefined).map((t) => t.id));
    const doors = things.filter((t) => t.kind === DOOR);
    this.doorways = new Set(doors.flatMap((t) => [...(t.area !== undefined ? t.cells : []), ...(t.leads !== undefined && t.to ? [t.to] : [])]).map(String));
  }

  serialize(): SerializedWorldMap {
    return this.committed;
  }
}
