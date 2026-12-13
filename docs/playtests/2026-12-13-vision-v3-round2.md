# Playtest: Vision V3, round 2 (2026-12-13)

The same three Claude Haiku agents (Barnaby the sailor, Rosa the baker, Mabel the neighbour) played
with the same brief as round 1, for 14–15 minutes each. They ran on a fresh world on the local
backend, using `feature/vision` at `378ec9f`. Changes since round 1:

- the player range went from 12 to 16 (the place formula is unchanged);
- `wait` reports players coming into view (which ends the wait) and going out of view;
- `Next:` hints say `<name in view>`;
- refusals list what is in view;
- the place descriptions are fixed.

## Results

| | Baseline | Round 1 (range 12) | Round 2 (range 16) |
| --- | --- | --- | --- |
| Conversations with messages | 12 | 4 | 9 (each pair 3 times) |
| Messages (Rosa / Barnaby / Mabel) | 96 (36/35/25) | 47 (18/10/19) | 86 (29/23/34) |
| Conversations per agent | B 9, R 8, M 7 | B 2, R 3, M 3 | 6 each |
| Walk-over timeouts | 1 | 0 | 0 |
| First invite / message after the last join | 5 s / 46 s | 90 s / 100 s | 3 s / 16 s |
| Time to first conversation | B 5 s, R 5 s, M 69 s (timed out) | B 90 s, M 90 s, R 357 s | B 3 s, M 3 s, R 71 s |
| Total time in conversation | 7m08s | 2m43s | 5m29s (24–27% of each agent's time) |
| Moves the agents chose (to place / player / coordinates) | 2 (0/0/2) | 21 (20/0/1) | 4 (3/0/1) |
| Input errors | 8 | 0 | 3 (all crossed invites) |
| Same author twice in a row | 24 of 84 | 4 of 43 | 2 of 77 |

The conversations stayed in character, and a storyline carried across them: Barnaby's late wife
Edith, her marmalade tin, the teapot and a bench at the south windmill. Barnaby walked to the south
windmill after talking about it.

## Isolation (positions every 3 s, range 16)

| Player | Nobody in view | Longest stretch |
| --- | --- | --- |
| Barnaby | 0% | none |
| Rosa | 7% | 57 s |
| Mabel | 0% while others were in the world | none |

- No stretch was longer than 2 minutes (round 1 had 4), and the three were never all out of view at
  once (45% of round 1).
- At least 7 places were in view at every sample.

**The spawn decided most of this.** Mabel spawned 10 and 14 cells from the others. With the
engine's uniform random spawn, and at range 16:

- a player sees nobody at spawn 61% of the time;
- at least one of three players spawns alone 91% of the time;
- all three spawn isolated 47% of the time.

Round 2 was a lucky draw, roughly 1 in 11. After the first 2½ minutes the agents stayed within 9
cells of each other, around the south windmill.

**View events:** both came-into-view events that could be acted on were acted on within 1 second,
and they ended the round's only stretch of isolation.

## Issues the agents reported

None was caused by vision.

- **Saying goodbye (town-s9n, town-5qm), in all 9 conversations.** The leaver says goodbye and leaves
  0.1–0.2 s later. The partner's `wait` returns on the goodbye, so their own farewell is refused with
  "You are not in a conversation. Invite someone first". The error should say who left.
- **Crossed invites are misreported (new bug).** When two players invite each other within a second,
  the CLI's `invite` reports success for the other player's invite, and a refusal doesn't say "X has
  just invited you". The engine's error text also names the inviter instead of the invitee. A
  two-way came-into-view event made one of these three crossings more likely.
- **Cosmetic wording that predates vision:**
  - "walking to" is shown while talking (the engine snaps players together when a conversation
    starts);
  - "Walking to (x, y); now at (a, b)" reads as contradictory;
  - after a goodbye, the hint still says to wait for a reply;
  - `wait --json` prints the whole `look`.

## Conclusions

1. Keep the player range at 16. A player still sees only about a quarter of the map.
2. Spawning near others (town-lx6.10) is still needed: the spawn point is now the main cause of
   isolation.
3. town-57p (walk-over timeout) matters little now: there were no timeouts in either round.
4. V3 is ready to close once the range and the spawn proposal are decided.
5. The CLI fixes that would most improve play: saying goodbye (town-s9n), crossed invites (new bug),
   and the wording above.
