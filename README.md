# Chat Strands

A pane beside your Claude Code chat with one row per subject, each with its
own reply box. A long session holds many subjects at once; here you see which
ones wait on you, and answer each where it sits.

```
/plugin install chat-strands --marketplace agent-grade/chat-strands
```

![The Strands pane: four open strands, two of them waiting on you. The first is open and shows its log, a reply box, Resolve and Pin.](docs/pane-light.png#gh-light-mode-only)
![The Strands pane: four open strands, two of them waiting on you. The first is open and shows its log, a reply box, Resolve and Pin.](docs/pane-dark.png#gh-dark-mode-only)

## Install

In a terminal session, type the line above at the prompt. From a shell:

```sh
claude plugin install chat-strands --marketplace agent-grade/chat-strands
```

In the desktop app: click + next to the prompt box, then Plugins, Add
marketplace with `agent-grade/chat-strands`, then Add plugin.

## Use it

Type this in the chat:

```
/strands
```

The pane opens. From there the agent opens a strand for each subject, marks the
ones that wait on you, and closes them when they are done. You answer in the
pane.

In the pane:

- **Open a strand** by its title to see its log and reply. The agent gets your
  reply as a normal prompt that starts with the strand's title, so "B, but
  shorter" is enough.
- **Resolve** closes a strand and sends what is still in its reply box. **Pin**
  lifts one. The agent hears of both with your next prompt. Closed strands stay
  under **N closed**, with **Reopen**.
- **The box at the bottom** sends a thought that belongs to no strand, such as
  "We also need a licence for the font". The agent opens a strand for it.

The chat still works as before. "What should I look at first?" gets an answer
from the strands.

How to read a row: a filled dot is something you said, a hollow one is the
agent's. The three bars say how hard the strand pulls, from the agent's side.
Strands that wait on you come first. A hatched stretch is from before the
conversation was compacted: the agent has it only as a summary.

## What it does on your machine

It talks to no server, and it reads and writes no files. It adds one
command, `/strands`, and one tool, `mcp__chat-strands__update`, with which the
agent keeps the list. With your prompts it tells the agent which strands are
open and what you did in the pane. The strands live in the session and end
with it.

<details>
<summary><b>What the agent is told, exactly</b></summary>

- The tool's description asks for one strand per subject, and for the strands to
  be right before the agent answers: a question it ends on waits on you, what
  you called finished is closed.
- The tool takes a list of strands: `id`, `title`, a one-line `note`, the
  `handle` it already goes by (a PR or issue number), `waits`, `pull` (0 to 3)
  and `done`. A strand left out stays as it is.
- With your prompt, when it changed since the last one: the open strands, and
  what you closed, reopened, pinned or unpinned in the pane.
- A strand that pulls and has not moved for two hours is named, with a request
  to update or close it.
- After a turn with several edits or subagent launches and no strand moved, the
  agent is asked to open or update one.
- Your prompts that start with `[a strand's title]` go to that strand's log. So
  does the first line of the answer, if the agent did not update the strand
  itself.

</details>

<details>
<summary><b>Where it draws</b></summary>

Panes need a recent Claude Code: 2.1.287 or later in the terminal, and in VS
Code the extension at 2.1.299 or later.

- **Desktop app and VS Code:** cards with a timeline, as in the picture. In VS
  Code the title stands above the row, and an open strand's reply and actions
  below it.
- **Terminal:** the same rows as text, without the timeline.

</details>

<details>
<summary><b>Troubleshooting</b></summary>

- **`/strands` is unknown.** Check with `/plugin` that Chat Strands is installed
  and enabled, then start a new session.
- **A strand is out of date.** The top of the pane says when it last changed. Ask
  the agent to update it, or resolve it yourself.
- **An update does not arrive.** `claude plugin update chat-strands@strands` takes
  the newest version; start a new session after it.

Something else: [open an issue](https://github.com/agent-grade/chat-strands/issues).

</details>

<details>
<summary><b>Develop</b></summary>

Try it from a clone:

```sh
claude --plugin-dir /path/to/chat-strands
```

Check a change:

```sh
claude plugin validate .
claude plugin test .
```

Work lands on `dev`. Every release bumps `version` in
`.claude-plugin/plugin.json`, since installed copies update only when that
string changes. A release bumps it on `dev`, fast-forwards `main` to it, and
tags `vX.Y.Z` there.

</details>

## Status

Early: the look and the tool may still change between versions.

[MIT](LICENSE)
