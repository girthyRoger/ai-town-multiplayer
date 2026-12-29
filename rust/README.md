# A slice of the town server in Rust

An experiment to compare with the current server, not a migration. It answers `look`, `move`, `stop`, `wait`, `listen`
and the subscription to `news:latest`, for the newest contract; the rest of the game is missing.

- `rules/`: the engine's step, walking and path finding, what characters notice, and those commands. No networking,
  database or clock inside: whoever runs it brings the time, the dice and the saving.
- `server/`: keeps one town in memory, answers over HTTP in the form the CLI already speaks, and saves what changed to
  SQLite after every step.
- `reference/`: the other side of the comparison, which runs the TypeScript rules as they are.

From this folder, with an unpacked `convex export` of a private town in `<export>`:

    node reference/build.mjs <out>
    node <out>/prepare.mjs town <export> town.json                  # the town the Rust server starts from
    node <out>/record.mjs <export> recording.jsonl 300 1            # 300 s of commands and answers, seed 1
    cargo run --release -p rules --bin replay -- town.json recording.jsonl    # every answer that differs
    cargo run --release -p server -- town.json saved.sqlite 127.0.0.1:3330

`node <out>/prepare.mjs tables rules/data/tables.json` writes the game's tables and texts again when they change.
`reference/load.mjs` sends either server the same calls at the same moments; the players' tokens are `load-0`, `load-1`
and so on, so their hashes have to be in the town's sessions.
