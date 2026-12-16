// Based on https://codepen.io/inlet/pen/yLVmPWv.
// Copyright (c) 2018 Patrick Brouwer, distributed under the MIT license.

import { PixiComponent, useApp } from '@pixi/react';
import { Viewport } from 'pixi-viewport';
import { Application } from 'pixi.js';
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
  children?: ReactNode;
};

// Zoomed out as far as allowed, the screen shows this many tiles across (the 32 px town showed half
// its 45-tile width); zoomed in, a tile is at most this many screen px (3x of a 32 px tile).
const MIN_VISIBLE_TILES = 22.5;
const MAX_TILE_PX = 96;
// Two taps this close in time and place zoom in (town-f51).
const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_PX = 30;

// https://davidfig.github.io/pixi-viewport/jsdoc/Viewport.html
export default PixiComponent('Viewport', {
  create(props: ViewportProps) {
    const { app, children, viewportRef, tileDim, ...viewportProps } = props;
    const viewport = new Viewport({
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access
      events: app.renderer.events,
      passiveWheel: false,
      ...viewportProps,
    });
    if (viewportRef) {
      viewportRef.current = viewport;
    }
    // Activate plugins. Gestures as in Google Maps (town-f51): one finger (or the mouse) drags, two
    // fingers pinch to zoom, the wheel zooms, a double-tap (or double-click) zooms in.
    viewport
      .drag()
      .pinch({})
      .wheel()
      .decelerate()
      .clamp({ direction: 'all', underflow: 'center' })
      .setZoom(-10)
      .clampZoom({
        minScale: (1.04 * props.screenWidth) / (MIN_VISIBLE_TILES * tileDim),
        maxScale: MAX_TILE_PX / tileDim,
      });
    // A tap selects a character only if the town didn't move (gesture.ts).
    viewport.on('pointerdown', () => {
      gesture.moved = false;
    });
    viewport.on('drag-start', () => {
      gesture.moved = true;
    });
    viewport.on('pinch-start', () => {
      gesture.moved = true;
    });
    let lastTap = { at: 0, x: 0, y: 0 };
    viewport.on('clicked', (e) => {
      const now = performance.now();
      const near = Math.hypot(e.screen.x - lastTap.x, e.screen.y - lastTap.y) < DOUBLE_TAP_PX;
      if (now - lastTap.at < DOUBLE_TAP_MS && near) {
        lastTap = { at: 0, x: 0, y: 0 };
        const scale = Math.min(viewport.scale.x * 2, MAX_TILE_PX / tileDim);
        viewport.animate({ scale, position: e.world, time: 250, ease: 'easeInOutSine' });
      } else {
        lastTap = { at: now, x: e.screen.x, y: e.screen.y };
      }
    });
    return viewport;
  },
  applyProps(viewport, oldProps: any, newProps: any) {
    Object.keys(newProps).forEach((p) => {
      if (
        p !== 'app' &&
        p !== 'viewportRef' &&
        p !== 'children' &&
        p !== 'tileDim' &&
        oldProps[p] !== newProps[p]
      ) {
        // @ts-expect-error Ignoring TypeScript here
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        viewport[p] = newProps[p];
      }
    });
  },
});
