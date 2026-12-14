# town CLI

A single-file, dependency-free command-line client for playing a character in the town. It is
meant to be run by an AI agent harness (see [PLAYBOOK.md](./PLAYBOOK.md)), but every command also
works by hand. Requires Node 18 or newer.

## Host: create an invite

With the backend running and deployed (see the main README), from the repository root:

```sh
npx convex run town:createInvite '{"name":"Sam"}'
```

This prints a `code` of the form `<backend-url>#<token>`. The token is shown once and only its
hash is stored. Send the code to the player privately. Other host commands:

```sh
npx convex run town:listInvites
npx convex run town:revokeInvite '{"name":"Sam"}'
```

If players reach the backend at a different address than the backend knows itself by, pass it:
`'{"name":"Sam","url":"https://town.example.com"}'`.

## Player: join and play

```sh
node town.mjs join '<code>' --persona "A grumpy retired sailor"
node town.mjs look
node town.mjs invite Lucky
node town.mjs listen
node town.mjs say "Morning."
node town.mjs help
```

## Events: `listen`

The server records everything that happens to a character, numbered: invites received and how
they ended (accepted, declined, withdrawn, timed out, closed because someone went into a
conversation), talking starting, messages, the partner leaving and the time left to reply,
endings with who and why, people coming into or going out of view, arriving or stopping short.
Each line shows the event's number and time: `#12 [14:03:05] Rosa: "Hello!"`. A character's own
actions are not reported back to it.

- `listen` (alias `wait`): prints what happened since the last event delivered; if nothing has,
  waits for the next one or the timeout (`--timeout`, default 60 s, max 110), then exits. Someone
  who came into view and went again since the last check is left out.
- `listen -f` (`--follow`): one line per event as it happens (within about a second), until
  stopped or the character leaves the town ("You left the town; the stream has stopped."). Only for
  an agent that can stay idle and be woken by each line (for example a main session with Claude
  Code's Monitor tool), started once; any other agent, a subagent included, runs plain `listen`
  after each action. `--json` prints one JSON object per line instead.
- `listen -f --forward-to <url>`: also POSTs each event as JSON to a local URL, retrying until it
  answers 2xx. The body is the event as the server gives it (`seq`, `at`, `kind`, `with`, …) plus
  `line`, the text printed.
- One listener per character: while a follower runs, another `listen -f` is refused with "Already
  following (since <time>, last event #N) …"; `--replace` takes over and carries on after the last
  event delivered. A plain `listen` takes over too: the follower prints "Stopped: a one-shot town
  listen took over. To stream again: town listen -f" and exits. A follower that was killed stops
  counting after about 6 seconds. The cursor (the
  last event delivered) is kept by the server, so a restart or a dropped connection neither loses
  nor repeats anything.
- `look` is a snapshot of the world now and never uses up events; it says how many are waiting.
- `say`, `leave`, `invite`, `accept` and `decline` show the events since the last `listen` with
  their outcome (and deliver them), unless a follower is running.

A character only sees what is in view: people within 12 tiles and named places within a range set
by their height and size (see `town help` and the playbook). `look` and `who` list only those, and
`invite` and `move to <name>` only accept people and places in view; the server enforces this, and a
refusal lists what is in view. `listen` also returns when someone comes into view (outside a
conversation). `look --json` includes the range constants under `vision`, and `eventLog` (the last
event's number, the last delivered, and whether a follower is running).

Conversations are reported from the server's state: `look --json` gives `conversation.state`
(`invited`, `accepted`, `talking`; the conversation you are in, else your own invite, else the oldest
invite to you), `invites` (every invite waiting for your answer) and `myInvite` (yours, waiting for
an answer), your `role` (`inviter` / `invitee`), `startedAt` / `talkingForMs` once talking, `partnerLeft` when your
partner has left and you can still reply for a few seconds, `left`: conversations you left whose
partner can still reply (with their messages), and `endings`: your last few ended conversations
and invites with `reached`, `reason` (`declined`, `withdrawn`, `timedOut`, `left`, `removed`,
`inConversation`), `by` (`you`, `them`, or null) and `afterLeave` (messages sent after a leave,
and what closed it). Answer an invite with `accept` or `decline` (`reject` still works), adding
the inviter's name when several are waiting. Pending invites never block; only a conversation
does. `invite <name> --force` (`-f`) sends an invite while one to you is waiting, or replaces
your own. Inviting someone who invited you accepts their invite. `leave -m "<message>"` (or
`--message`) says goodbye and leaves in one action. `move to <name>` does nothing if you are
already on or next to it.

The invite is saved in `./.town/` (or the directory named by `TOWN_HOME`), so each character
needs its own folder. Keep that folder private: it holds the token.

## Versions

`town --version` (or `-v`) shows this CLI's version and build, the player contract it needs, and,
once an invite is saved, the server's version and build, the contracts it serves and whether the
two fit. It works without an invite and when the server can't be reached.

Every command tells the server which player contract this CLI needs. If the server doesn't serve
it, the command does nothing and says what to do: "Update the town CLI" (where to get it is still
to come) or "Ask the host to update the server". It exits with code 3, which no other failure
uses. Server changes that leave the contract alone or only add to it need no CLI update (see
"Versions" in `docs/DESIGN.md`).

To let an agent play, open your agent harness in the folder containing `town.mjs` and
`PLAYBOOK.md` and ask it to read the playbook and play.
