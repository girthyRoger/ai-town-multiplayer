# Tile classes tools

Source for the tile classes (see docs/DESIGN.md, "Map and tile classes") and for the
[Map tile classes](https://claude.ai/artifact/384BXqP61Dfb6JfGNnMtZ2) artifact (private to its owner).

| File | What it is |
| --- | --- |
| `classes.json` | Class tree, classification rules (`[col0, col1, row0, row1, classId]` rectangles on the 45-column tileset sheet; later rules win) and the empty overlay tiles |
| `edits.json` | Snapshot of the per-tile edits from the artifact database (collection `tiles`); Claude refreshes it on request |
| `generate.mjs` | `npm run tile-classes`: writes `data/tileClasses.ts`, stops on unclassified map tiles, lists changed tiles. `--check` only verifies |
| `lib.mjs`, `collision.mjs` | Shared logic: classification, class resolution, top tile, collision fixes |
| `collision-fixes.mjs` | Lists cells whose walkability disagrees with their class |
| `apply-collision.mjs` | Applies the reviewed fixes to `data/gentle.js` and writes `collision-exceptions.json` (`--dry-run` to preview) |
| `build.mjs`, `page/template.html` | Builds the artifact page into `page/dist/` (ignored by git) from the files above and the map |

Decisions about classes and the review are recorded in the beads (epic `town-ty8` and its tasks).
