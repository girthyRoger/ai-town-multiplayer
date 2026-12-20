// Whether the pointer that is down (or was last down) on the town has panned or pinched it: a tap
// on a character selects it only when the town did not move (town-f51), so starting a pan on a
// character's sprite doesn't open its sheet. Set by PixiViewport, read by Player.
//
// characterTapAt: when a tap last selected a character (page time), so the same tap is not also
// read as a tap on the house behind them (PixiGame).
export const gesture = { moved: false, characterTapAt: 0 };
