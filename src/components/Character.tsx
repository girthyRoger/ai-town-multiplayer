import { ISpritesheetData, Spritesheet } from 'pixi.js';
import { useState, useEffect, useCallback, useMemo } from 'react';
import { AnimatedSprite, Container, Graphics, Sprite, Text } from '@pixi/react';
import * as PIXI from 'pixi.js';
import * as bubbleSheetData from '../../data/animations/tiny-bubbles.json';
import * as hungerSheetData from '../../data/animations/tiny-hunger.json';
import { loadSpritesheet } from './spritesheets.ts';
import { artUrl } from '../art.ts';
import { CARRIED_HEIGHT, StackItem } from './Stacks.tsx';
import type { WorkKind } from '../../convex/aiTown/works.ts';
import { Carrying, WATER } from '../../convex/aiTown/stacks.ts';

// Character frames are 32x32 (Tiny Farm RPG pack): the body is about 13 px wide, the feet on row 25
// and the top of the head near row 6. The anchor puts the feet 6 px below the tile centre (x, y), so
// a character stands on its tile.
const FRAME = 32;
const FEET_ROW = 25;
const FEET_BELOW_CENTRE = 6;
const ANCHOR = { x: 0.5, y: (FEET_ROW + 1 - FEET_BELOW_CENTRE) / FRAME };
// Someone fishing has frames of 64x64, for the line and the bobber, with the character in the middle: the
// anchor that puts the feet in the same place, and what of it a tap is on (the character, not the water).
const FISHING_FRAME = 64;
const FISHING_ANCHOR = { x: 0.5, y: 0.5 + ((ANCHOR.y - 0.5) * FRAME) / FISHING_FRAME };
const BODY = new PIXI.Rectangle(-FRAME / 2, -FRAME * ANCHOR.y, FRAME, FRAME);
// Top of the head relative to (x, y).
const HEAD_TOP = 6 - (FEET_ROW + 1 - FEET_BELOW_CENTRE);
// Where the bottom of what is held above the head is, relative to (x, y): on the raised hands.
const HELD_AT = -7;
// Where the bottom of a bucket hangs from each hand, relative to (x, y); one bucket is in the first.
// Seen from the side (facing right; mirrored for left) the first is in the near hand.
const BUCKETS_AT = {
  front: [{ x: -5.5, y: 7 }, { x: 6.5, y: 7 }],
  side: [{ x: -3.5, y: 7 }, { x: 5.5, y: 6 }],
};
// The near hand of the side views, in the frame facing right: drawn again over the near bucket, so
// the hand holds the handle.
const NEAR_HAND = { x: 11, y: 19, w: 4, h: 3 };
// How far each frame of an animation drops the head and hands, px; what is carried goes with them.
const WALK_DROP = [1, 1, 0, 1, 1, 0];
const DROPS: Record<string, number[]> = {
  walk: WALK_DROP,
  idle: [0, 1, 1, 1],
  carry: [0, 1, 0, 1],
  carrywalk: WALK_DROP,
  lift: [4, 3, 1, 1],
};
// The pack's animation for each work (town-ryd.7), of all that there are, so that work the server begins to send is drawn. It has
// none for planting, milling, baking, cooking and the like: bending down to the ground, and lifting, stand in for them.
const WORK_ANIMATIONS: Record<WorkKind, { kind: string; frames?: number }> = {
  tilling: { kind: 'hoe' },
  planting: { kind: 'lift', frames: 2 },
  harvesting: { kind: 'sickle' },
  watering: { kind: 'water' },
  milling: { kind: 'lift' },
  baking: { kind: 'lift' },
  cooking: { kind: 'lift' },
  toolmaking: { kind: 'lift' },
  fishing: { kind: 'fish' },
  chopping: { kind: 'axe' },
  // The nearest that the pack has to hammering.
  building: { kind: 'axe' },
  repairing: { kind: 'axe' },
  forging: { kind: 'axe' },
  smelting: { kind: 'lift' },
  sawing: { kind: 'lift' },
  gutting: { kind: 'lift' },
  mining: { kind: 'pickaxe' },
};
const WORK_SPEED = { hoe: 0.14, sickle: 0.14, lift: 0.05, fish: 0.05, axe: 0.14, pickaxe: 0.14, water: 0.1 } as Record<string, number>;
// The sack that fills beside a miller, relative to (x, y).
const SACK_AT = { x: 12, y: 7 };
// Where the fish caught so far lie, on the ground behind someone fishing, as both hands are on the rod.
const CATCH_AT = { x: -12, y: 7 };
// What someone fishing does between waits, each frame once: throw the line out as they start; and for each fish,
// wind the line in, lift the fish out, look at it, and throw the line out again. The names are the sheet's kinds.
type FishingAct = 'cast' | 'land';
const FISHING_ACTS: Record<FishingAct, string[]> = {
  cast: ['cast'],
  land: ['reel', 'reel', 'reel', 'catch', 'cast'],
};
const ACT_SPEED = 0.14;
// The last frame of `catch` stays this many frames longer.
const HOLD_CATCH = 5;
// The pack's fall (4 frames), played once: about half a second.
const FALL_SPEED = 0.12;
// The pack's idle loop: 200 ms a frame at 60 fps.
const IDLE_SPEED = 1000 / 200 / 60;
// The pack's sleep pose (town-4rn.8): two frames, a slow breathing bob, about 650 ms each. It is
// only a head and hands, made to lie over a bed's blanket: its frame is centred on the bed's top
// cell (x, y) and starts 4 px above that cell (the pack's own placement, checked on a render).
const SLEEP_SPEED = 1000 / 650 / 60;
const SLEEP_ANCHOR = { x: 0.5, y: 0 };
const SLEEP_TOP = -12;
// Sitting: how far the frame is moved from the cell's middle, towards the chair's back and up, so the
// sitter's back is against it (the user's choice of 22 Dec 2026).
const SEAT_AT = { back: 1, y: -1 };
// Where the z's start: over someone lying on the ground (lower than a standing head), and beside
// the pillow in a bed.
const ZS_AT = { ground: { x: 4, y: HEAD_TOP + 8 }, bed: { x: 6, y: SLEEP_TOP + 6 } };

// Spritesheets are parsed once per image and shared by every character using them.
function useSheet(url: string, data: ISpritesheetData) {
  const [sheet, setSheet] = useState<Spritesheet>();
  useEffect(() => {
    let live = true;
    void loadSpritesheet(url, data).then((s) => live && setSheet(s));
    return () => {
      live = false;
    };
  }, [url]);
  return sheet;
}

export const Character = ({
  textureUrl,
  spritesheetData,
  x,
  y,
  orientation,
  isMoving = false,
  isThinking = false,
  isSpeaking = false,
  emoji = '',
  hunger,
  fainted = false,
  asleep,
  hidesZs = false,
  seated = false,
  eating = false,
  carrying,
  working,
  isViewer = false,
  speed = 0.1,
  onClick,
}: {
  // Path to the texture packed image.
  textureUrl: string;
  // The data for the spritesheet: walk animations down/up/left/right, idle_<direction> idle loops.
  spritesheetData: ISpritesheetData;
  // The pose of the NPC.
  x: number;
  y: number;
  orientation: number;
  isMoving?: boolean;
  // Shows a thought bubble if true.
  isThinking?: boolean;
  // Shows a speech bubble if true.
  isSpeaking?: boolean;
  emoji?: string;
  // Shows the hunger cloud, cream (hungry) or red (starving) (town-3xm.1); not while fainted.
  hunger?: 'hungry' | 'starving';
  // Lies down: the player has fainted from hunger.
  fainted?: boolean;
  // Asleep (town-4rn.8), with z's above the head. In a bed: the pack's sleep pose, laid over the
  // bed whose top cell is (x, y). On the ground: lying down, the pose of someone who fainted (the
  // z's tell the two apart: a fainted character has none).
  asleep?: 'bed' | 'ground';
  // Asleep where the z's are drawn by what is over them (LeanTos.tsx).
  hidesZs?: boolean;
  // Sitting on a chair whose cell is (x, y) (town-7lw.1).
  seated?: boolean;
  // Shows the pack's yummy-face bubble: eating at a berry bush (town-3xm.2) or eating bread (town-ryd.6).
  eating?: boolean;
  // What is carried, drawn above the head as the pack does (town-ryd.1); no count. Water is in
  // buckets at hand level, one in each hand (town-ryd.4).
  carrying?: Carrying;
  // Working the soil (town-ryd.2, town-ryd.3), milling or baking (town-ryd.5, town-ryd.6), fishing (town-8lk.1), or cutting
  // a tree (town-8lk.2).
  working?: WorkKind;
  // Highlights the player.
  isViewer?: boolean;
  // The speed of the walk animation.
  speed?: number;
  onClick: () => void;
}) => {
  const spriteSheet = useSheet(textureUrl, spritesheetData);

  // Left frames are the right ones mirrored, baked into the sheet by `npm run art`.
  const roundedOrientation = Math.floor(orientation / 90) % 4;
  const direction = ['right', 'down', 'left', 'up'][roundedOrientation] ?? 'down';
  const inBed = asleep === 'bed' && !fainted;
  // Lying on the ground: fainted, or asleep there. The pack's fall plays once and its last frame stays.
  const lying = fainted || asleep === 'ground';
  const atWork = lying || inBed ? undefined : working;
  // Work that the sheets have no frames of, or that a newer server sends, is drawn standing.
  const how: (typeof WORK_ANIMATIONS)[WorkKind] | undefined = atWork && WORK_ANIMATIONS[atWork];
  const work = how && spriteSheet?.animations[`${how.kind}_${direction}`] ? how : undefined;
  const fishing = atWork === 'fishing';
  const overhead = carrying?.kind === WATER || fishing ? undefined : carrying;
  const sitting = seated && !lying && !inBed;
  const kind = sitting ? 'sit' : work ? work.kind : overhead ? (isMoving ? 'carrywalk' : 'carry') : isMoving ? 'walk' : 'idle';
  const animation = lying ? `dead_${direction}` : inBed ? 'sleep' : kind === 'walk' ? direction : `${kind}_${direction}`;

  const caught = fishing ? carrying?.count ?? 0 : 0;
  const [act, endAct] = useFishingAct(fishing, caught);
  const acting = useMemo(() => {
    const all = spriteSheet?.animations;
    if (!act || !all?.[`cast_${direction}`]) return undefined;
    const parts = FISHING_ACTS[act].map((kind) => {
      const frames = all[`${kind}_${direction}`];
      return kind === 'catch' ? [...frames, ...Array<PIXI.Texture>(HOLD_CATCH).fill(frames[frames.length - 1])] : frames;
    });
    // `landed`: the frame from which the fish is off the line, and on the ground.
    return { textures: parts.flat(), landed: parts.slice(0, -1).flat().length };
  }, [spriteSheet, act, direction]);
  // Changes with what is played, so that each starts at its first frame.
  const playing = acting ? `${act}_${caught}_${direction}` : animation;

  // The frame showing, so what is carried moves with the body.
  const [shown, setShown] = useState({ playing, frame: 0 });
  const frame = shown.playing === playing ? shown.frame : 0;
  const onFrame = useCallback(
    (frame: number) => setShown((was) => (was.playing === playing && was.frame === frame ? was : { playing, frame })),
    [playing],
  );
  const drop = lying || inBed ? 0 : DROPS[kind]?.[frame] ?? 0;

  const side = direction === 'left' || direction === 'right';
  const mirror = direction === 'left' ? -1 : 1;
  // Someone tipping water out has it in the can of that animation.
  const buckets = carrying?.kind === WATER && kind !== 'water' ? BUCKETS_AT[side ? 'side' : 'front'].slice(0, carrying.count) : [];
  // Only the near bucket of a side view hangs in front of the body.
  const bucket = (i: number) =>
    carrying && buckets[i] && <StackItem key={i} item={carrying} x={buckets[i].x * mirror} y={buckets[i].y + drop} />;
  // Bubbles, the hunger cloud and the emoji start above what is carried, so neither hides the other.
  const top = HEAD_TOP - (overhead ? CARRIED_HEIGHT : 0);

  // The same list on every render: a new one would start the animation again, and so render again.
  const frames = work?.frames;
  const textures = useMemo(() => {
    const all = spriteSheet?.animations[animation] ?? spriteSheet?.animations[direction];
    return frames ? all?.slice(0, frames) : all;
  }, [spriteSheet, animation, direction, frames]);

  if (!textures) return null;
  // The first fish is not on the ground until it is off the line.
  const onGround = fishing && !(acting && act === 'land' && caught === 1 && frame < acting.landed);

  return (
    <Container x={x} y={y} hitArea={fishing ? BODY : null} interactive={true} pointertap={onClick} cursor="pointer">
      {isViewer && <ViewerIndicator />}
      {!side && bucket(0)}
      {bucket(1)}
      {/* Keyed by animation, so a change of direction or of walking/standing starts the new loop at
          its first frame (setting textures on a playing sprite would stop it). */}
      <AnimatedSprite
        key={playing}
        isPlaying
        textures={acting?.textures ?? textures}
        loop={!lying && !acting}
        onComplete={endAct}
        animationSpeed={
          acting ? ACT_SPEED : lying ? FALL_SPEED : inBed ? SLEEP_SPEED : work ? WORK_SPEED[work.kind] : isMoving ? speed : IDLE_SPEED
        }
        onFrameChange={onFrame}
        anchor={inBed ? SLEEP_ANCHOR : fishing ? FISHING_ANCHOR : ANCHOR}
        x={sitting ? -mirror * SEAT_AT.back : 0}
        y={inBed ? SLEEP_TOP : sitting ? SEAT_AT.y : 0}
      />
      {asleep && !fainted && !hidesZs && <Zs {...ZS_AT[asleep]} />}
      {overhead && <StackItem item={overhead} x={0} y={HELD_AT + drop} />}
      {side && buckets.length > 0 && (
        <>
          {bucket(0)}
          <NearHand body={textures[frame] ?? textures[0]} drop={drop} mirrored={mirror < 0} />
        </>
      )}
      {onGround && carrying && <StackItem item={carrying} x={CATCH_AT.x * mirror} y={CATCH_AT.y} />}
      {working === 'milling' && work && <StackItem item={{ kind: 'flour' }} x={SACK_AT.x * mirror} y={SACK_AT.y} />}
      {isThinking && <Bubble key="thought" kind="thought" x={eating ? BESIDE : -3} y={top} />}
      {isSpeaking && <Bubble key="speech" kind="speech" x={eating ? BESIDE : 3} y={top} />}
      {eating && <EatingBubble x={isThinking || isSpeaking ? -BESIDE : 0} y={top} />}
      {hunger && (
        // Keyed by colour: a player who becomes starving gets the red cloud popping in afresh.
        <HungerCloud key={hunger} kind={hunger} x={0} y={top} />
      )}
      {emoji && (
        // Above the head, or above the bubble when there is one. Rendered at a high resolution so
        // it stays sharp when zoomed in.
        <Text
          x={0}
          y={top - (isThinking || isSpeaking ? 17 : hunger ? 31 : 1)}
          scale={0.45}
          resolution={8}
          text={emoji}
          anchor={{ x: 0.5, y: 1 }}
        />
      )}
    </Container>
  );
};

/** What someone fishing is doing other than waiting, and how to end it. Someone already fishing when first seen waits. */
function useFishingAct(fishing: boolean, caught: number): [FishingAct | undefined, () => void] {
  const [was, setWas] = useState({ fishing, caught });
  const [act, setAct] = useState<FishingAct>();
  if (was.fishing !== fishing || was.caught !== caught) {
    setWas({ fishing, caught });
    setAct(!fishing ? undefined : !was.fishing ? 'cast' : caught > was.caught ? 'land' : act);
  }
  return [act, useCallback(() => setAct(undefined), [])];
}

/** The piece of a side view's frame that has the near hand in it, over the bucket it holds. */
function NearHand({ body, drop, mirrored }: { body: PIXI.Texture; drop: number; mirrored: boolean }) {
  const x = mirrored ? FRAME - NEAR_HAND.x - NEAR_HAND.w : NEAR_HAND.x;
  const y = NEAR_HAND.y + drop;
  const texture = useMemo(
    () => new PIXI.Texture(body.baseTexture, new PIXI.Rectangle(body.frame.x + x, body.frame.y + y, NEAR_HAND.w, NEAR_HAND.h)),
    [body, x, y],
  );
  return <Sprite texture={texture} x={x - FRAME * ANCHOR.x} y={y - FRAME * ANCHOR.y} />;
}

// The pack's bubbles (UI/dialogue box.png): pop in, then loop the "..." (speech) or the appearing
// dots (thought). Drawn with the bottom centre at (x, y), so the tail points down at the head.
// How far from the middle of the head each of two bubbles is, as someone eats and talks: they are 16 px wide.
const BESIDE = 8;
const BUBBLE_URL = '/ai-town/assets/tiny/tiny-bubbles.png';
const POP_IN_SPEED = 0.2; // 4 frames in about a third of a second
const LOOP_SPEED = { speech: 0.1, thought: 0.07 };
function Bubble({ kind, x, y }: { kind: 'speech' | 'thought'; x: number; y: number }) {
  const sheet = useSheet(BUBBLE_URL, bubbleSheetData as unknown as ISpritesheetData);
  const [popped, setPopped] = useState(false);
  // The pop-in's end is hooked up on the sprite itself, not as an onComplete prop: @pixi/react
  // re-applies props on every render (each frame here) and warns for every prop left undefined,
  // which the looping sprite's onComplete would be.
  const popIn = useCallback((sprite: PIXI.AnimatedSprite | null) => {
    if (sprite) sprite.onComplete = () => setPopped(true);
  }, []);
  if (!sheet) return null;
  const name = popped ? kind : `${kind}_in`;
  return (
    <AnimatedSprite
      key={name}
      ref={popped ? undefined : popIn}
      x={x}
      y={y}
      anchor={{ x: 0.5, y: 1 }}
      textures={sheet.animations[name]}
      isPlaying
      loop={popped}
      animationSpeed={popped ? LOOP_SPEED[kind] : POP_IN_SPEED}
    />
  );
}

// The hunger cloud (data/art/manifest.json, tiny-hunger): it grows, then its dots appear one at a
// time, and it stays as it is; nothing else moves. Drawn with the bottom centre of its frame at the top
// of the head, so the cloud sits 8 px above it.
const HUNGER_URL = '/ai-town/assets/tiny/tiny-hunger.png';
function HungerCloud({ kind, x, y }: { kind: 'hungry' | 'starving'; x: number; y: number }) {
  const sheet = useSheet(HUNGER_URL, hungerSheetData as unknown as ISpritesheetData);
  if (!sheet) return null;
  return (
    <AnimatedSprite
      x={x}
      y={y}
      anchor={{ x: 0.5, y: 1 }}
      textures={sheet.animations[`${kind}_in`]}
      isPlaying
      loop={false}
      animationSpeed={POP_IN_SPEED}
    />
  );
}

// Asleep (town-4rn.8): z's rising from the head, one more every beat, then none. Drawn here, as
// the pack has none. Rendered at a high resolution so they stay sharp when zoomed in.
const Z_BEAT_MS = 600;
const Z_STEPS = [
  { x: 0, y: 0, scale: 0.3 },
  { x: 4, y: -5, scale: 0.38 },
  { x: 9, y: -11, scale: 0.46 },
];
const Z_STYLE = new PIXI.TextStyle({
  fontFamily: 'VCR OSD Mono, monospace',
  fontSize: 16,
  fontWeight: 'bold',
  fill: 0xffffff,
  stroke: 0x281a1c,
  strokeThickness: 4,
});
export function Zs({ x, y }: { x: number; y: number }) {
  const [beat, setBeat] = useState(1);
  useEffect(() => {
    const timer = setInterval(() => setBeat((b) => (b + 1) % (Z_STEPS.length + 1)), Z_BEAT_MS);
    return () => clearInterval(timer);
  }, []);
  return (
    <Container x={x} y={y}>
      {Z_STEPS.slice(0, beat).map((z, i) => (
        <Text key={i} x={z.x} y={z.y} scale={z.scale} resolution={8} text="z" style={Z_STYLE} anchor={{ x: 0.5, y: 1 }} />
      ))}
    </Container>
  );
}

function ViewerIndicator() {
  const draw = useCallback((g: PIXI.Graphics) => {
    g.clear();
    g.beginFill(0xffff0b, 0.5);
    // An ellipse under the feet.
    g.drawRoundedRect(-7, FEET_BELOW_CENTRE - 2, 14, 5, 100);
    g.endFill();
  }, []);

  return <Graphics draw={draw} />;
}

// Eating (town-3xm.2): the pack's speech bubble with the yummy face (UI/speech bubble, emojis,
// reaction.png, from npm run art's UI pieces), its tail at the top of the head.
const EATING_URL = '/ai-town/assets/tiny/ui/eating.png';
function EatingBubble({ x, y }: { x: number; y: number }) {
  const texture = useMemo(() => PIXI.Texture.from(artUrl(EATING_URL), { scaleMode: PIXI.SCALE_MODES.NEAREST }), []);
  return <Sprite texture={texture} x={x} y={y} anchor={{ x: 0.5, y: 1 }} />;
}
