# Tile classes tools

Source for the tile classes (see docs/DESIGN.md, "Map and tile classes") and for the
[Map tile classes](https://claude.ai/artifact/384BXqP61Dfb6JfGNnMtZ2) artifact (private to its owner).

| File | What it is |
| --- | --- |
| `classes.json` | Class tree (root `feature`), classification rules (`[col0, col1, row0, row1, classId]` rectangles on the 45-column tileset sheet; later rules win), the empty overlay tiles, and `sprites`: per sprite sheet (name without `.json`) a class and its `walk` and `sight` footprints (`[col0, col1, row0, row1]` cell rectangles relative to the sprite's top-left cell). Sheets with no entry have no properties |
| `edits.json` | Snapshot of the edits from the artifact database (collection `tiles`): tiles keyed by number, sprites by `sprite:<sheet>`; Claude refreshes it on request |
| `generate.mjs` | `npm run tile-classes`: writes `data/tileClasses.ts`, stops on unclassified map tiles or invalid sprite entries, lists changed tiles and sprites. `--check` only verifies |
| `lib.mjs`, `collision.mjs` | Shared logic: classification, class resolution, top tile, sprite placement, collision fixes |
| `collision-fixes.mjs` | Lists cells whose walkability disagrees with their tile class and sprite walk footprints |
| `apply-collision.mjs` | Applies the reviewed fixes to `data/gentle.js` and writes `collision-exceptions.json` (`--dry-run` to preview) |
| `build.mjs`, `page/template.html` | Builds the artifact page into `page/dist/` (ignored by git) from the files above and the map |
| `places.json` | Place labels (Vision V1): per candidate place its name, description, merges, splits or ignored flag, plus the candidate settings (`minArea`, `groups`, `spritePlaces`). Drafted by Claude; later a snapshot of the artifact's db collection `places` |
| `places-lib.mjs` | Candidate places from the map and tile classes, and `resolvePlaces` (labels applied; the page runs the same code) |
| `places.mjs` | `npm run places`: writes `data/places.ts`; `--check` only verifies, `--list` prints every place |
| `places-snapshot.mjs` | Copies a dump of the db collection `places` into `places.json` |

## Places

Places are the named features players will be able to refer to ("the lake", "the east windmill"). Every map cell
belongs to exactly one candidate place:

- each windmill and the campfire (its walk and sight footprints), and the waterfall (its four columns and the
  splashes as one place; sparkles and splashes are never places of their own);
- every other cell: connected areas (4-neighbour) of the same class of the visible tile. `groups` makes several
  classes count as one: forest canopy, edge and fringe; open water and shore; cliff face, rim and corner;
- areas under `minArea` (6) cells merge into the neighbour they share the longest edge with.

A candidate's id is its group plus its first cell in reading order (`forest-0-0`, `windmill-52-18`), so labels
survive regeneration as long as the map does not change there. In `places.json` an entry for a candidate gives
`name` and `description`, or `ignored: true` (with a `note`), or `mergeInto: <id>`. A split is an entry with
its own id (`split-<x>-<y>`) and `cells` (`"x,y"` strings) that it takes from whatever holds them. `height`
overrides the computed height (only the waterfall does: water effects have no height of their own).

A place's height is the tallest height on at least a tenth of its cells (so stray props merged in from small
areas do not raise it); it blocks sight if most of its cells do. Both come from the tile classes, sprites stacked.
The open grassland (1821 cells) is ignored: it is too large and featureless to be a place, and the lone props
merged into it (crates, stones, stumps, signs, small trees) are ignored with it.

`npm run places` fails if a candidate has no name and is not ignored, two places share a name (ignoring a leading
"the"), a label names a candidate that no longer exists, or a blocked cell is in no named or ignored place. The
places test also fails if a description names a place with a shorter sight range than the described place (a
player who sees the described place might not see the named one); describe by direction or by bigger places.

**Labelling.** Open the Places section of the artifact: one colour per place, with its name. Tap a place to rename
it, edit its description, ignore it, merge it into another place (Separate undoes a merge), or split cells off
(tap or drag across its cells, then Make a new place; Undo split gives them back). Each change is saved as one
document per place id in the db collection `places`, holding the whole entry; the page shows places.json's
drafts until a document exists, and Back to Claude's draft deletes it.

**Into the game.** Ask Claude to snapshot the labels: it lists the db collection `places`, saves the documents to
a file and runs `node tools/tile-classes/places-snapshot.mjs <file>`, then `npm run places` (fix any problem it
reports), rebuilds and republishes the page so the drafts match, and commits `places.json` and
`data/places.ts`. After deploying, `npx convex run map:refresh` carries the places into running worlds without a
reset (they are part of the world's map). If the map or the classes change, run `npm run places`: new
candidates need labels, and labels of candidates that vanished must be removed.

Decisions about classes, the review and places are recorded in the beads (epics `town-ty8` and `town-lx6`).
