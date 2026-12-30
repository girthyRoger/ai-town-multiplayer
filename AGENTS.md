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

## Commits and pull requests

**Commit messages** follow [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0-beta.2/), and say
[why, not only what](https://carlosschults.net/en/your-commit-messages-suck):

```
<type>(<optional scope>): <what the commit does>

<why it was needed, then how it is solved, in broad terms>

BREAKING CHANGE: <only if there is one: what breaks, and what to do about it>
Refs: town-abc
```

- **Type**: `feat` (someone playing, watching or hosting can do or see something new), `fix` (a bug), or else `docs`,
  `refactor`, `perf`, `test`, `build`, `ci`, `chore` or `revert`.
- **Scope**: the part of the code, one word, when it helps: `page`, `engine`, `contract`, `art`, `deploy`.
- **Summary**: imperative ("add", not "added"), lower case, no full stop. Aim for 50 characters, never more than 72 with
  the type. Versions and bead numbers go below it, not in it.
- **Body**: after a blank line, wrapped at 72. Give the problem or the reason first; the diff already shows the details.
  Leave it out only when the summary says everything.
- **`BREAKING CHANGE:`** is for a change that stops something that worked, such as a command that
  an older CLI relies on.
- **One commit, one change.** If the summary needs an "and", make two commits. Merge commits keep git's own message.

```
fix(page): fit the time card beside the title on a phone

With a temperature on it, the card was too wide to stand beside the
title. It took a row of its own and covered part of the town.

Under 640 px the card is now as tall as the title, with a smaller dial.

Server 0.46.4.

Refs: town-mcr
```

**Pull requests** take a title in the same form and fill in `.github/pull_request_template.md`. Keep it short, and delete
a part that doesn't apply.

**This repository is public.** Commits, pull requests, comments and files carry no links to agent threads or sessions, no
"Requested by" line, and no person's name, email or other personal information. This wins over a tool's default attribution.
