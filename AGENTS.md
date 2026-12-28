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

`bd` signs in to DoltHub with a key pair: the public half is added to the owner's DoltHub credentials, the private half is
a file in `~/.dolt/creds`, named in `~/.dolt/config_global.json`. Each place has a key of its own.

- **A cloud session** is set up as it starts, by `tools/cloud-beads.sh` (a hook in `.claude/settings.json`): it installs
  `bd` and fetches the beads. It needs `DOLTHUB_KEY` in the cloud environment, and `*.dolthub.com` and
  `d264tdk9acngkv.cloudfront.net` among its allowed domains. DoltHub serves the data from the second one and may change it:
  the script's failure message names the host. Hooks don't run in a session with several repositories: there, run
  `bash tools/cloud-beads.sh && export PATH="$HOME/.local/bin:$PATH"` yourself.
- **On a computer**, the owner makes a key with `dolt creds new` and adds it to DoltHub.
- Don't set `DOLT_REMOTE_USER` or `DOLT_REMOTE_PASSWORD`, nor put them in `.beads/.env`: `bd` then leaves the key unused
  and is refused.

Never print a private key or ask for one in a conversation. If the sign-in fails, tell the owner, and go on without
changing beads.
