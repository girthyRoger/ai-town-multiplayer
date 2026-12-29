---
name: town-ui
description: The design language of AI Town's spectator page. Use before adding or changing anything a viewer sees in src/ - a panel, a character sheet tab, a phone sheet, an icon, a meter, a label or a style in src/index.css - or when mocking one up for the user.
---

# The spectator page's design language

Settled with the user on 24 Dec 2026 (beads town-3fb.9 and town-3fb.11). It is for watching only: nothing on the
page buys, sells, takes or speaks.

## The pieces

They are in `src/components/Panel.tsx`, and their styles are the `ui-*` classes in `src/index.css`. Use them. A new
piece goes there too, so that every panel gets it.

| Piece | For | Not for |
|---|---|---|
| `ui-window` | the frame of every panel and phone sheet | a box inside a panel |
| `Title` (plank and close button) | the one title at the top | headings further down |
| `Inset` | every block of what is told | |
| `Label` (small tan capitals) | naming an inset, or a part of a tab | a block that is plain without one |
| `Tabs` | parts of one panel that are read one at a time | actions |
| `Slot` | goods, with their count; greyed when there are none | anything that is not goods |
| `Coins` | any number of coins | |
| `GoodDays` | how many good days a character has had, in a chapter won by them | the board, which has them in a column |
| `Bar` | how much there is of something with an end: a daily limit, the wood a fire can hold, the wear of a thing, the straw that is left, the work on a site | needs and health: those are `NeedMeter` |
| `NeedMeter` (a row of `NEED_METERS`) | health, energy and hunger, in that order, on a character's sheet | anything with a number |
| `Face` | a character in a list, or the one a thing belongs to (a field's owner, at the top of its panel, with their name large) | |
| `ui-speech` | words a character said | anything else |
| `ui-paper` (parchment) | the notice board, as it is paper pinned up in the town | other panels |

- **Insets are plain and dark.** The user tried framed ones and chose plain.
- **Tabs are folder tabs, not buttons.** The open one has the inset's colour and joins it; the others are planks with
  no bottom edge.
- **`ui-late`** is for what is overdue or unpaid. Red is for nothing else in text.

## Use the art pack first

Look in the pack before drawing anything in CSS, in all of its folders: things are often filed where one would not
look (the market stall is under Beach). For panels, the best sheets are `UI/0.2.png` (windows, planks), `UI/button.png`,
`UI/HUD.png` (coins, plus, minus, arrows), `UI/Inventory/` and `UI/speech bubble, emojis, reaction.png` (faces).

1. Add the source and the crop to `data/art/manifest.json` (`sources`, then `ui.images`), cut to its own pixels.
2. Run `npm run art` (it needs the pack). Commit the manifest and `data/art/tables.json`.
3. Show it with `Pixels`, or, if it is stretched from its edges, add it to `PIECES` and use `var(--ui-<name>)` in a
   `border-image`.

**The pack is licensed. Never commit or publish its pixels**, nor a screenshot or mockup that shows them.
`public/assets/tiny/` is git-ignored for that reason.

- Scale by whole numbers (2x as a rule), with `image-rendering: pixelated`. No rounded corners, blur or gradients.
- Every piece needs a plain colour under it, as the page must work without the pack.

## Words and numbers

- Short: a feeling is a word or two with a plus or minus ("Slept on ground"), two marks when it moves mood a lot. A
  new feeling needs its words in `FEELING_LABELS` (`src/feelings.ts`).
- Needs and health are meters with no numbers. Health has its own fill (`health-fill`, 27x3) and icon (`health-icon`, 10x8),
  the red and the heart of the pack's own bar; without the pack a plain red and a `+` show. Goods and coins have numbers.
- Coins on a character's sheet are what they hold now. The notice board shows what is written on it, which may be older.
- An empty part says so in a few words ("No deals yet."), and its tab stays.

## Layout

- One panel is open at a time: at the right on desktop, from the top of the page to its footer, and from the bottom on a phone (767 px or less).
- Keep in sight what is looked at often; put what is read behind tabs. A sheet that gets busy needs less on it, or a tab.
- On desktop every panel is as tall as the page allows, however little is in it: what is in it starts at the top, and scrolls when it is longer.
- On desktop all of a character's sheet under the title scrolls as one, with one scroll bar, and the tabs stop at the top (`ui-tabs-stuck`). No box
  inside a panel scrolls by itself, but for Talk (`NewestLast.tsx`): its newest message is at the bottom, and the details above fold away while one reads back.
- On a phone a character's sheet peeks first. A thing's panel opens whole (`fit` in `BottomSheet`).
- A thing opens from a tap anywhere on it as drawn, with a hand cursor, and no margin around it
  (`src/panels.ts`: `PANELS`, `panelAt`; the hands are `MarketHands` in `Market.tsx`).
- A thing's panel is of that one thing, by its id, and is put together of parts (`shows`, each a `PanelPart`): a new kind is a row there
  that names its parts, and a new part is one that every panel can have. A building has its panel by itself.

## Before calling it done

1. For a new look, show the user a mockup made with the real art and fonts, and build it once they approve.
2. Look at it running, on desktop and at phone size, with real content and with none.
3. Update "Web page" in `docs/DESIGN.md`.

Not yet in this language: the page's title, the clock, the "Inside …" button and the credits (`town-panel`), and the
footer.

The draughts board close up (`DraughtsBoard.tsx`, town-7lw.3) is the one panel in the middle of the page, over a
dimmed town, and the one a tap outside closes. Its board and pieces are our own pixel art.
