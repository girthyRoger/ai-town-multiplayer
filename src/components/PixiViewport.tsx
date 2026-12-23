// Based on https://codepen.io/inlet/pen/yLVmPWv.
// Copyright (c) 2018 Patrick Brouwer, distributed under the MIT license.

import { PixiComponent, useApp } from '@pixi/react';
import { Pinch, Viewport, Wheel } from 'pixi-viewport';
import { Application, IPointData, Point } from 'pixi.js';
import { MutableRefObject, ReactNode } from 'react';
import { gesture } from './gesture';

export type ViewportProps = {
  app: Application;
  viewportRef?: MutableRefObject<Viewport | undefined>;

  screenWidth: number;
  screenHeight: number;
  worldWidth: number;
  worldHeight: number;
  // Map tile size in px; zoom limits are set in tiles so the town looks the same whatever its tile size.
  tileDim: number;
  // How the area sits in the window when fully zoomed out; 'fill' unless given.
  fit?: Fit;
  // A tap or click that did not pan, pinch or zoom, in world px (it may lie outside the world).
  onTap?: (world: IPointData) => void;
  children?: ReactNode;
};

type Tappable = Viewport & { onTap?: (world: IPointData) => void };

// How an area sits in the window when zoomed out as far as allowed. 'fill' (the town): it just
// fills the window, so nothing outside the map ever shows (town-45z). 'contain' (a room, town-4rn.4):
// the whole of it shows, centred, on whatever is drawn round it. Zoomed in, a tile is at most
// this many screen px (3x of a 32 px tile).
export type Fit = 'fill' | 'contain';
const MAX_TILE_PX = 96;
// Chromium sends a trackpad pinch as ctrl+wheel events whose deltaY is -100 * ln(scale), a few px
// each. A ctrl+mouse-wheel notch (deltaY about 100, or in lines) zooms like a plain wheel notch.
const PINCH_DELTA_PER_E = 100;
const WHEEL_NOTCH_DELTA = 50;
// Two taps this close in time and place zoom in (town-f51).
const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_PX = 30;

type Size = { screenWidth: number; screenHeight: number; worldWidth: number; worldHeight: number };

function zoomLimits(p: Size & { tileDim: number; fit?: Fit }) {
  if (p.fit === 'contain') {
    // A small area on a big screen fits at more than the usual closest zoom: then it stays at
    // the size that fits.
    const minScale = Math.min(p.screenWidth / p.worldWidth, p.screenHeight / p.worldHeight);
    return { minScale, maxScale: Math.max(MAX_TILE_PX / p.tileDim, minScale) };
  }
  return {
    minScale: Math.max(p.screenWidth / p.worldWidth, p.screenHeight / p.worldHeight),
    maxScale: MAX_TILE_PX / p.tileDim,
  };
}

// The wheel zooms as before, but a trackpad pinch scales the town by exactly the fingers' ratio
// (town-wh5): pixi-viewport damps it like a wheel step, several times slower than the fingers.
class PinchWheel extends Wheel {
  wheel(e: WheelEvent): boolean {
    const notch = e.deltaMode !== 0 || Math.abs(e.deltaY) >= WHEEL_NOTCH_DELTA;
    if (!e.ctrlKey || notch || this.paused) {
      return super.wheel(e);
    }
    const viewport = this.parent;
    const point = viewport.input.getPointerPosition(e);
    const anchor = viewport.toLocal(point);
    viewport.scale.set(viewport.scale.x * Math.exp(-e.deltaY / PINCH_DELTA_PER_E));
    viewport.emit('zoomed', { viewport, type: 'wheel' });
    viewport.plugins.get('clamp-zoom', true)?.clamp();
    const moved = viewport.toGlobal(anchor);
    viewport.x += point.x - moved.x;
    viewport.y += point.y - moved.y;
    viewport.plugins.get('clamp', true)?.update();
    viewport.emit('moved', { viewport, type: 'wheel' });
    return !viewport.options.passiveWheel;
  }
}

// Two fingers scale the town by exactly their distance's ratio since the pinch began, and the spot
// under their midpoint stays under it (town-wh5). pixi-viewport's pinch sums per-event steps from
// pixi's touch events, which can miss a finger's moves, so a pinch zoomed less than the fingers moved.
// This one reads the fingers from the canvas's own pointer events.
class ProportionalPinch extends Pinch {
  private fingers = new Map<number, Point>();
  private start: { dist: number; scale: number; anchor: IPointData } | null = null;
  private dom: HTMLElement;
  private listeners: [string, (e: PointerEvent) => void][];

  constructor(viewport: Viewport) {
    super(viewport);
    const touch = (f: (e: PointerEvent) => void) => (e: PointerEvent) => {
      if (e.pointerType === 'touch' && !this.paused) f(e);
    };
    this.listeners = [
      ['pointerdown', touch((e) => this.track(e))],
      ['pointermove', touch((e) => this.fingers.has(e.pointerId) && this.track(e))],
      ['pointerup', touch((e) => this.lift(e))],
      ['pointercancel', touch((e) => this.lift(e))],
    ];
    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access
    this.dom = viewport.options.events.domElement;
    for (const [type, f] of this.listeners) this.dom.addEventListener(type, f as EventListener);
  }

  destroy() {
    for (const [type, f] of this.listeners) this.dom.removeEventListener(type, f as EventListener);
    super.destroy();
  }

  // pixi-viewport's own pinch handling is replaced; a move while pinching is ours.
  down(): boolean {
    return false;
  }
  move(): boolean {
    return this.pinching;
  }
  up(): boolean {
    return false;
  }

  private track(e: PointerEvent) {
    const point = new Point();
    // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
    this.parent.options.events.mapPositionToPoint(point, e.clientX, e.clientY);
    const isNew = !this.fingers.has(e.pointerId);
    this.fingers.set(e.pointerId, point);
    if (isNew || !this.start) {
      this.begin();
    } else {
      this.zoom();
    }
  }

  private lift(e: PointerEvent) {
    this.fingers.delete(e.pointerId);
    this.begin();
  }

  private pair() {
    const [a, b] = this.fingers.values();
    return {
      mid: new Point((a.x + b.x) / 2, (a.y + b.y) / 2),
      dist: Math.max(Math.hypot(b.x - a.x, b.y - a.y), 1),
    };
  }

  // A pinch (re)starts from wherever the first two fingers are now; with fewer, it ends.
  private begin() {
    const viewport = this.parent;
    if (this.fingers.size < 2) {
      this.start = null;
      if (this.pinching) {
        this.pinching = false;
        viewport.emit('pinch-end', viewport);
      }
      return;
    }
    const { mid, dist } = this.pair();
    this.start = { dist, scale: viewport.scale.x, anchor: viewport.toLocal(mid) };
  }

  private zoom() {
    const viewport = this.parent;
    const start = this.start;
    if (!start || this.fingers.size < 2) return;
    // Announced on the first move, after pixi has handled the fingers' own pointerdowns, so a pinch
    // never counts as a tap on a character (gesture.ts).
    if (!this.pinching) {
      this.pinching = true;
      viewport.emit('pinch-start', viewport);
    }
    const { mid, dist } = this.pair();
    viewport.scale.set((start.scale * dist) / start.dist);
    viewport.emit('zoomed', { viewport, type: 'pinch', center: mid });
    viewport.plugins.get('clamp-zoom', true)?.clamp();
    const moved = viewport.toGlobal(start.anchor);
    viewport.x += mid.x - moved.x;
    viewport.y += mid.y - moved.y;
    viewport.plugins.get('clamp', true)?.update();
    viewport.emit('moved', { viewport, type: 'pinch' });
  }
}

// https://davidfig.github.io/pixi-viewport/jsdoc/Viewport.html
export default PixiComponent('Viewport', {
  create(props: ViewportProps) {
    const { app, children, viewportRef, tileDim, onTap, ...viewportProps } = props;
    const viewport: Tappable = new Viewport({
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access
      events: app.renderer.events,
      passiveWheel: false,
      ...viewportProps,
    });
    viewport.onTap = onTap;
    if (viewportRef) {
      viewportRef.current = viewport;
    }
    // Activate plugins. Gestures as in Google Maps (town-f51): one finger (or the mouse) drags, two
    // fingers pinch to zoom, the wheel zooms, a double-tap (or double-click) zooms in.
    viewport.drag();
    viewport.plugins.add('pinch', new ProportionalPinch(viewport));
    viewport.plugins.add('wheel', new PinchWheel(viewport));
    viewport
      .decelerate()
      .clamp(props.fit === 'contain' ? { direction: 'all', underflow: 'center' } : { direction: 'all' })
      .clampZoom(zoomLimits(props))
      // Opens fully zoomed out, on the middle of the town.
      .setZoom(zoomLimits(props).minScale, true)
      .moveCenter(props.worldWidth / 2, props.worldHeight / 2);
    // Where the tap being handled fell, from 'clicked' until its 'pointertap'.
    let tapped: IPointData | undefined;
    // A tap selects a character only if the town didn't move (gesture.ts).
    viewport.on('pointerdown', () => {
      gesture.moved = false;
      tapped = undefined;
    });
    viewport.on('drag-start', () => {
      gesture.moved = true;
    });
    viewport.on('pinch-start', () => {
      gesture.moved = true;
    });
    let lastTap = { at: 0, x: 0, y: 0 };
    viewport.on('clicked', (e) => {
      tapped = { x: e.world.x, y: e.world.y };
      const now = performance.now();
      const near = Math.hypot(e.screen.x - lastTap.x, e.screen.y - lastTap.y) < DOUBLE_TAP_PX;
      if (now - lastTap.at < DOUBLE_TAP_MS && near) {
        lastTap = { at: 0, x: 0, y: 0 };
        const scale = Math.min(viewport.scale.x * 2, Math.max(MAX_TILE_PX / tileDim, viewport.scale.x));
        viewport.animate({ scale, position: e.world, time: 250, ease: 'easeInOutSine' });
      } else {
        lastTap = { at: now, x: e.screen.x, y: e.screen.y };
      }
    });
    // pixi-viewport says 'clicked' on pointerup, before pixi sends the tap's 'pointertap' to the
    // character under it. onTap waits for that 'pointertap' to bubble up here, so a character has
    // already claimed its tap (gesture.characterTapAt) when onTap asks.
    viewport.on('pointertap', () => {
      const at = tapped;
      tapped = undefined;
      if (at) viewport.onTap?.(at);
    });
    return viewport;
  },
  applyProps(viewport: Tappable, oldProps: ViewportProps, newProps: ViewportProps) {
    viewport.onTap = newProps.onTap;
    const sizeKeys = ['screenWidth', 'screenHeight', 'worldWidth', 'worldHeight', 'tileDim'] as const;
    if (!sizeKeys.some((k) => oldProps[k] !== newProps[k])) {
      return;
    }
    // On a resize or a phone rotation the limits follow the window; a viewer who was fully zoomed
    // out stays fully zoomed out.
    const wasFullyOut = viewport.scale.x <= zoomLimits(oldProps).minScale * 1.001;
    viewport.resize(
      newProps.screenWidth,
      newProps.screenHeight,
      newProps.worldWidth,
      newProps.worldHeight,
    );
    viewport.clampZoom(zoomLimits(newProps));
    if (wasFullyOut) {
      viewport.setZoom(zoomLimits(newProps).minScale, true);
    }
    viewport.plugins.get('clamp', true)?.update();
  },
});
