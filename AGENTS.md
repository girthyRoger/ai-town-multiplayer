# For agents working on this repository

## Beads: where work and decisions are kept

Work and decisions are tracked in beads (`bd`), and beads are the source of truth over the docs. The database is shared
through a **private DoltHub database**, `girthyroger/town-beads`. Each machine has a copy of its own, which it syncs. It
is not synced through this GitHub repository, which is public.

**Every session**

1. Before you read or change beads: `bd dolt pull`. On a machine with no copy yet: `bd bootstrap --yes`.
2. After each change, or a few made together: `bd sync`. It pulls, checks for conflicts, and pushes. Do it at once, not at
   the end of the session: a cloud session's files can be lost.
3. If `bd sync` stops at a conflict (exit code 2), look at both sides with `bd conflicts` and settle it by what each says.
   If you can't tell which is right, ask the owner. Never use `--force`.

**Take care**

- Beads under an epic are numbered in turn (`town-4rn.19`, `town-4rn.20`), so two sessions that add to one epic at the
  same time can take the same number. Sync right before and right after you create one.
- Never put emails, tokens or other secrets in a bead. `.beads/issues.jsonl` is a public export: before you commit it,
  take the owners' email addresses out of it.
- `bd` 1.4.0 or later is needed. All machines should run the same version, as a newer one can change the database's form.

**Signing in**

`bd` reads `DOLT_REMOTE_USER` (the DoltHub user name) and `DOLT_REMOTE_PASSWORD` (a DoltHub API token) from the
environment, or from `.beads/.env`, which git ignores. In a cloud session they are set in the cloud environment, whose
allowed domains must have `*.dolthub.com`. Never print the token, pass it as an argument, or ask for it in a
conversation. If the sign-in fails, tell the owner, and go on without changing beads.
