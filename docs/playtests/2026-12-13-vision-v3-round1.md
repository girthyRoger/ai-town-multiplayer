# Playtest: Vision V3, round 1 (2026-12-13)

Three Claude Haiku agents (Barnaby the sailor, Rosa the baker, Mabel the neighbour) played the town
through the `town` CLI for about 13–14 minutes each. They ran on a fresh world on the local
self-hosted backend, using branch `feature/vision` at `24c4383`: player range 12, place range
8 + 3 × height + √cells, and 31 drafted places. The brief was the same as the baseline run, plus
one extra report item about the `Next:` hints and about stretches of seeing nobody.

## Results compared with the baseline (everyone could see everyone)

| | Baseline | V3 round 1 |
| --- | --- | --- |
| Conversations with messages | 12 | 4 (every pair talked) |
| Messages | 96 | 47 |
| Walk-over timeouts | 1 | 0 |
| First invite after the last join | ~5 s | 90 s |
| Moves the agents chose themselves | 2 | 21 (20 to a named place) |
| Input errors | 8 | 0 |
| Longest conversation | 14 messages | 14 messages |

The conversations stayed in character, and a storyline carried across them: Barnaby's Halifax
widow and the "squeaky sourdough" travelled from Mabel to Rosa and back to Barnaby.

## Isolation (from positions sampled every 3 s)

| Player | Nobody in view | Longest stretch |
| --- | --- | --- |
| Barnaby | 68% | 2m48s |
| Rosa | 60% | 5m19s (from her spawn point, 34 cells from the others) |
| Mabel | 48% | 2m15s |

At least 9 places were in view at every sample, so no agent was ever without something to head
for. All three were out of each other's view 45% of the time.

The same positions replayed with a different player range. This is biased, because the agents would
have moved differently:

| Range | All three isolated | Share of map in view |
| --- | --- | --- |
| 12 | 45% | 15% |
| 16 | 4% | 26% |
| 20 | 3% | 41% |

## Issues the agents reported

Caused by vision:
- `wait` doesn't report a player coming into or leaving view. Barnaby and Rosa were in view of each
  other for 21 s without noticing, then didn't meet for another 6 minutes.
- The `Next:` hint offers `move to <name>` without saying the target must be in view. Some place
  descriptions name smaller places that can't be seen from as far away (the west windmill mentions
  the fallen log; the east tent mentions the campfire). The west tent's "fallen log nearby" refers
  to a log that is about 30 cells away.

Already known (existing beads):
- The end of a conversation is reported late, so `say` fails with "invite someone first" (town-s9n).
- Players reply to the message before last because there's no turn-taking (town-5qm).
- A message sent just before you leave is printed after `leave` without a label (town-e5l).
- The archived message count is too low (town-33n).

Not bugs: an invite race in which both players invited each other at once (the wording could be
clearer), and the automatic walk-over after an accepted invite.

## Recommendations

1. Raise the player range from 12 to 16.
2. Keep the place formula, but fix descriptions that name places smaller than themselves.
3. Add a `wait` event when a free player comes into or leaves view.
4. Say "in view" in the `Next:` hint, and list what *is* in view when a target can't be seen.
5. Spawn new players within view of someone, or near a central landmark.
6. Keep town-57p (walk-over timeout) at low priority: vision removed the long cases.
7. Run the playtest again after these changes.
