// Whether the pointer that is down (or was last down) on the town has panned or pinched it: a tap
// on a character selects it only when the town did not move (town-f51), so starting a pan on a
// character's sprite doesn't open its sheet. Set by PixiViewport, read by Player.
export const gesture = { moved: false };
