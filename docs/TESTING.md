# Testing

How changes to the town are tested, from fast in-process tests to a town played by AI agents.
The rules behind it are in bead town-rsv.

## Which test for what

| Test | What it covers | Run |
| --- | --- | --- |
| Subdomain tests (jest) | Each subdomain (conversations, vision, memory, …) through its entry point, in process, against an in-memory database. Test behaviour, not code shape: a few tests per subdomain, not one per function. Leave upstream tests alone. | `NODE_OPTIONS=--experimental-vm-modules npx jest` (Git Bash; `npx jest --clearCache` if suites fail to load) |
| Type checks | Convex functions, and the app, tools and tests | `npx tsc --noEmit -p convex` and `npx tsc --noEmit -p .` |
| CLI tests | The CLI's output against a stand-in server | `node --test` in [ai-town-multiplayer-cli](https://github.com/girthyRoger/ai-town-multiplayer-cli) |
| Full stack (CI) | A throwaway town built from the pull request, played by the latest CLI release and the oldest one the server still serves | Every pull request |
| Local end-to-end run | The change working in a real town, driven by hand with the CLI | Before every server pull request (below) |
| Agent playtest | How AI players actually use a feature, and what confuses them | When a feature changes what players do (below) |

## A private backend

Local runs and playtests get their own backend. **Never deploy to the shared one on
127.0.0.1:3210**: other sessions use it, and a deploy replaces their functions. Never use
`--prod` or `convex login` for this.

1. **Start it** from the image pinned in `docker-compose.yml` (same digest), on a free port pair, with
   its own volume:

   ```sh
   docker run -d --name <x>-backend -p 127.0.0.1:3320:3210 -p 127.0.0.1:3321:3211 \
     -v <x>-data:/convex/data \
     -e CONVEX_CLOUD_ORIGIN=http://127.0.0.1:3320 -e CONVEX_SITE_ORIGIN=http://127.0.0.1:3321 \
     <image from docker-compose.yml>
   ```

   It is up when `curl http://127.0.0.1:3320/version` answers.
2. **Admin key.** Generate it with `docker exec <x>-backend ./generate_admin_key.sh` straight into a
   private file (`umask 077`) outside the repository. Never print it.
3. **Deploy** the worktree with `CONVEX_SELF_HOSTED_URL=http://127.0.0.1:3320` and the key, either
   in the environment or in a temporary `.env.local` (back up any existing one and put it back
   afterwards). First check that the URL is the private port and that no `CONVEX_DEPLOYMENT` is
   set, in the file or the shell. Then run `git checkout -- convex/_generated`: deploys rewrite it,
   often with line endings only.
4. **Environment.** Anything the change needs, e.g. `npx convex env set OLLAMA_HOST
   http://host.docker.internal:<port>` for embeddings (an `ollama/ollama` container with the
   model pulled works). Check the backend container can reach it before relying on it.
5. **World.** `npx convex run init '{"numAgents":0}'` (the town has no built-in AI characters; any other number is refused).
   To reset: `testing:wipeAllTables` (it runs in the background; wait until `worlds` and
   `characters` are empty), then `init` again. A stopped engine resumes with `testing:resume`.
   To clear the town and keep the emails, sign-ins and characters: `testing:startAgain
   '{"confirm":"clear the town"}'`. It makes the new world itself, with no built-in characters;
   `testing:startedAgain` says when it is done.

## Characters

- **Sign-in.** `npx convex run auth:issueSignIn '{"email":"rosa@local.invalid","name":"Rosa"}'`
  creates the character and prints a one-time refresh token. Pipe it straight into the CLI, so it
  is never printed or saved: take `refreshToken` out of the JSON with a script, and pipe it into
  `town login http://127.0.0.1:<port> --with-token` run in the character's folder. Use `.invalid`
  emails, never real ones.
- **Names** must be unique and not those of the built-in characters (Alex, Lucky, Bob, Stella,
  Kurt, Alice, Pete, Kira, …).
- **One folder per character**, holding a small wrapper, so its sign-in stays in that folder:

  ```sh
  #!/bin/sh
  export TOWN_HOME="<folder>/.town" TOWN_CONFIG_DIR="<folder>/.town-config"
  exec node "<cli clone>/town.mjs" "$@"
  ```

  After signing in, the player runs `cd <folder> && ./town enter`.
- **The CLI** comes from a release tag, the CLI's `main`, or the matching CLI branch for a change
  that needs both; record which in the report.
- **Hunger** runs from full to empty in about 30 minutes of town time (it stands still while a
  character is away). For longer runs, top a character up with
  `testing:setHunger '{"name":"Rosa","value":100}'`, which works only while it is in the world.

## Agent playtests

AI agents play characters through the CLI, as real players would. Use them to see how agents
use a feature, not to check correctness: that is what the tests and the local run are for.

- **Players.** Real Claude Code sessions in the background (model Haiku), one per character, not
  subagents. Each runs in its character's folder. A session can leave `town watch` running and be
  woken by it, as a real player's can; a subagent is finished when it stops.
- **Before they start,** put each character in the town yourself:
  `./town enter --persona "<who they are>"`. Start the sessions soon after, as an idle character is
  removed after 5 minutes. Personas with something to want from each other (a question, a job, a
  favour) give the players reasons to talk and something to check afterwards.
- **Brief.** The goal and the few rules of the session, and nothing about how to reach the goal: no
  roles, steps, places or game mechanics. How players find out what the town can do is part of what
  a playtest measures. For example:

  > You live in AI Town. Play only through the CLI, run from this folder as `./town <command>`.
  > Start with `./town help play`. Never print anything in .town/ or .town-config/.
  > Your goal: <the goal, in a sentence>.

  Don't put PLAYBOOK.md in the folder: players read `town help`, and choose which topics to open.
- **Start** each one from its folder, with the brief after `--`:

  ```sh
  claude --bg --model haiku -n town-<name> --permission-mode dontAsk \
    --allowedTools "Bash(./town *),Monitor,ToolSearch" -- "<brief>"
  ```

  It prints the session's id. The folder must be somewhere Claude Code already trusts.
- **Stop** them with `claude stop <id>`, then `./town quit` in each folder.
- **Rounds.** To test anything that carries over between sessions (memory, for one), play two
  rounds with new sessions for the same characters: the second round's players know only what
  the server kept.
- **While they play,** look in with `claude logs <id>` now and then, rather than reading whole
  transcripts: they flood the context. For a cheap check, read a table with
  `npx convex data <table> --format jsonLines --limit 5`. The spectator page runs with
  `VITE_CONVEX_URL=http://127.0.0.1:3320 VITE_CONVEX_SITE_URL=http://127.0.0.1:3321 npx vite --port <free> --host 127.0.0.1`.
  Screenshots of the town show the licensed art pack: keep them private, never commit them.
- **Afterwards,** export what happened from the tables (`messages`, `archivedConversations`,
  `playerDescriptions`, `gameEvents`, `playerEvents`, and the feature's own), from a timestamp
  noted before the start. Count `messages` rows rather than trusting `numMessages`.
- **Check every finding against the server's records** before filing it. Agents read timing races
  as bugs, and sometimes report what they meant to do as what happened.
- **The report** is a claude.ai doc, not a file in the repository. Decisions that come out of it
  go in beads.

### Gotchas

- A character with no activity for 5 minutes is removed (it comes back with `town enter`, no code
  needed). The world sleeps after 5 minutes without a heartbeat; `town watch` or `town wait` is the heartbeat, and
  entering wakes the world.
- Players far apart may not meet within the 60-second walk-over after an invite is accepted.
- A `town wait` can return an event left over from an earlier walk, so the next move may redirect a
  walk still under way. When driving by hand, wait for the arrival you asked for.

## Cleanup

Stop what you started, and leave nothing behind:

- every player session is stopped (`claude stop <id>`);
- every character has quit (`town quit` in each folder), or the whole backend is deleted;
- `docker rm -f <x>-backend` and `docker volume rm <x>-data`, and the same for any helper
  containers (Ollama);
- the admin key file and the character folders deleted, by their full paths;
- background processes (vite, browsers) stopped by their task ids;
- the worktree's `.env.local` and `convex/_generated` back as they were.
