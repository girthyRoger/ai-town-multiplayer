# Playtest: conversation state (2026-12-13)

The same three Claude Haiku agents (Barnaby the sailor, Rosa the baker, Mabel the neighbour) played on
the local backend with `feature/conversation-state` (PR #5, `7b7d0ae`) at player range 12, on a fresh
world, for about 8 minutes. The brief was the round 2 brief, plus a question about how conversations
ended.

## Results

| | Round 2 (15 min, range 16) | This round (7.8 min, range 12) |
| --- | --- | --- |
| Conversations with messages | 9 (0.60/min) | 5 (0.64/min) |
| Messages | 86 (5.7/min) | 67 (8.6/min) |
| Input errors (engine) | 3 | 0 |
| Archive message count matches the messages | no (town-33n) | yes, 5 of 5 |
| False "accepted" | yes (town-6bo) | none |
| First invite / first message after the last join | 3 s / 16 s | 2.0 s / 10.6 s |
| Same author twice in a row | 2 of 77 | 15 of 62 (see "Out of phase") |

Every ending was recorded with how far it got, the reason, who ended it and the last-word outcome.

## How conversations ended

In 4 of 5 endings, the leaver said goodbye and left about 0.15 s later. The partner's `wait`
returned on the goodbye message, before the leave was processed. The partner then ran `say` or
`leave` instead of waiting again.

- **The prompt never arrived in time.** The respondent saw "You have the last word" before acting in
  0 of 5 endings. In c:3 it was shown after the last word had already been used.
- **Last words sent:** 2 of 5, both by Barnaby, and neither time did he know it was his last word.
  Both reached the leaver.
- **The window never ran its course.** It was open for 0.3–2.3 s each time, and never timed out.

## Issues

| | Issue | Class |
| --- | --- | --- |
| B1 | `say` and `leave` don't report the last-word window and don't update the cursor. The next `wait` repeats the goodbye and offers a last word that was already used or given up. | Bug in new CLI code (criterion 4) |
| B2 | `look`/`wait` still offer a last word after it has been sent, although `say` already refuses a second one | Bug in new code (criterion 2) |
| B3 | During the window, the leaver sees the respondent "talking with you" while also "Not in a conversation" | Bug in new code (criterion 2) |
| B4 | `leave` promises "They have the last word; town wait shows it", but 3 of 5 respondents left without one | Wording in new code |
| e | Crossed invites: "Mabel invited you first" exits 1; "Rosa has a pending invite" doesn't say to whom | Not a bug (criterion 3 met); wording |
| g | "Walking to X; now at (a, b)"; "town wait (for their reply)" after a goodbye; being walked during a conversation without a message | Pre-existing wording |

**Out of phase (pre-existing cause).** In 4 of 5 conversations, both players spoke first within a
second of each other. The invitee is told "Wait for them or say something", and each player then
answered the other's previous message for the whole conversation. In c:5, where the invitee waited,
this happened 0 times.

## Isolation (range 12)

- **Rosa:** nobody in view for 2m03s after spawning, 15 or more cells from the others.
- **Mabel:** nobody in view for 2m30s at the end, after walking to the great oak.
- **All three** were never out of view at the same time.

## Criteria (town-1oq)

1. Inviting: met.
2. One state everywhere: **not met** (B2, B3).
3. Crossed invites: met.
4. Last word: **partly met**. The mechanics work, but the respondent is never told in time (B1).
5. Endings: met.
6. History: met.
7. `town decline`: not exercised in play; covered by tests.
