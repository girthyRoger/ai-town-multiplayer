import { ISpritesheetData, Spritesheet } from 'pixi.js';
import { useState, useEffect, useCallback } from 'react';
import { AnimatedSprite, Container, Graphics, Text } from '@pixi/react';
import * as PIXI from 'pixi.js';
import * as bubbleSheetData from '../../data/animations/tiny-bubbles.json';
import { loadSpritesheet } from './spritesheets.ts';

// Character frames are 32x32 (Tiny Farm RPG pack): the body is about 13 px wide, the feet on row 25
// and the top of the head near row 6. The anchor puts the feet 6 px below the tile centre (x, y), so
// a character stands on its tile.
const FRAME = 32;
const FEET_ROW = 25;
const FEET_BELOW_CENTRE = 6;
const ANCHOR = { x: 0.5, y: (FEET_ROW + 1 - FEET_BELOW_CENTRE) / FRAME };
// Top of the head relative to (x, y).
const HEAD_TOP = 6 - (FEET_ROW + 1 - FEET_BELOW_CENTRE);
// The pack's idle loop: 200 ms a frame at 60 fps.
const IDLE_SPEED = 1000 / 200 / 60;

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
  const animation = isMoving ? direction : `idle_${direction}`;

  if (!spriteSheet) return null;
  const textures = spriteSheet.animations[animation] ?? spriteSheet.animations[direction];

  return (
    <Container x={x} y={y} interactive={true} pointerdown={onClick} cursor="pointer">
      {isViewer && <ViewerIndicator />}
      {/* Keyed by animation, so a change of direction or of walking/standing starts the new loop at
          its first frame (setting textures on a playing sprite would stop it). */}
      <AnimatedSprite
        key={animation}
        isPlaying={true}
        textures={textures}
        animationSpeed={isMoving ? speed : IDLE_SPEED}
        anchor={ANCHOR}
      />
      {isThinking && <Bubble key="thought" kind="thought" x={-3} y={HEAD_TOP} />}
      {isSpeaking && <Bubble key="speech" kind="speech" x={3} y={HEAD_TOP} />}
      {emoji && (
        // Above the head, or above the bubble when there is one. Rendered at a high resolution so
        // it stays sharp when zoomed in.
        <Text
          x={0}
          y={HEAD_TOP - (isThinking || isSpeaking ? 17 : 1)}
          scale={0.45}
          resolution={8}
          text={emoji}
          anchor={{ x: 0.5, y: 1 }}
        />
      )}
    </Container>
  );
};

// The pack's bubbles (UI/dialogue box.png): pop in, then loop the "..." (speech) or the appearing
// dots (thought). Drawn with the bottom centre at (x, y), so the tail points down at the head.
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
      isPlaying={true}
      loop={popped}
      animationSpeed={popped ? LOOP_SPEED[kind] : POP_IN_SPEED}
    />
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
