# Chat Strands

A pane beside your Claude Code chat with one row per subject, each with its
own reply box. A long session holds many subjects at once; here you see which
ones wait on you, and answer each where it sits.

```
/plugin install chat-strands --marketplace yurii-khi/chat-strands
```

![The Strands pane: four open strands, two of them waiting on you. The first is open and shows its log, a reply box, Resolve and Pin.](docs/pane-light.png#gh-light-mode-only)
![The Strands pane: four open strands, two of them waiting on you. The first is open and shows its log, a reply box, Resolve and Pin.](docs/pane-dark.png#gh-dark-mode-only)

## Install

In a terminal session, type the line above at the prompt. From a shell:

```sh
claude plugin install chat-strands --marketplace yurii-khi/chat-strands
```

The desktop app's local sessions and VS Code on the same computer then have it
too.

## Use it

Type this in the chat:

```
/strands
```

The pane opens. From there the agent opens a strand for each subject, marks the
ones that wait on you, and closes them when they are done. You answer in the
pane.

Try:

- "B, but shorter" in a strand's reply box, when the agent offered A and B.
- "We also need a licence for the font" in the box at the bottom. The agent opens
  a strand for it.
- "What should I look at first?" in the chat, which works as before.

In the pane:

- **Open a strand** by its title, or with `▸` in the terminal, to see its log
  and reply. The agent gets your reply as a normal prompt that starts with the
  strand's title.
- **Resolve** closes a strand and sends what is still in its reply box. **Pin**
  lifts one. The agent hears of both when it next updates its strands, or with
  the next prompt you type in the chat. Closed strands stay under **N closed**,
  with **Reopen**.
- **The box at the bottom** sends a thought that belongs to no strand.

How to read a row: on the timeline, a filled dot is something you said, a hollow
one is the agent's. The three bars say how hard the strand pulls, from the
agent's side. A hatched stretch is from before the conversation was compacted:
the agent has it only as a summary.

By default, strands that wait on you come first; **Order by** changes that. Your
reply never moves an open strand: the order is taken again when the agent's turn
ends and no reply from the pane is still in the queue. Two things put that off
while a card is open: the keyboard being in the pane, and words you typed in the
card and did not send, though these only once, until you type there again. The
new order then waits for the end of the next turn, or for **Pin**, **Order by** or
`/strands`, which take it at once; leaving the pane or folding the card does not
bring it. A strand that opens meanwhile enters below the open card, and one that
closes keeps its slot.

## What it does on your machine

It talks to no server, and it reads and writes no files. It adds one command,
`/strands`, and one tool, `mcp__chat-strands__update`, with which the agent keeps
the list. All it sends or adds goes into your own Claude Code conversation and
nowhere else.

**What the pane sends as a prompt**, when you press Enter in a box, **Resolve**
or **Reopen**:

- from a strand's reply box, your words with the strand's title in brackets
  before them: `[Release checklist] go with B`. **Resolve** and **Reopen** send
  what is still in that box, in the same form;
- from the box at the bottom, your words alone.

The plugin adds nothing else to these prompts.

**What it adds to a prompt you type in the chat**, as context for the agent, when
there is something new to say:

- the open strands, each with its note, and what you closed, reopened, pinned or
  unpinned in the pane;
- a strand that pulls and has not moved for two hours, with a request to update
  or close it;
- after a turn with two or more edits or subagent launches and no strand moved,
  a request to open or update one.

**Which tool calls it answers:** only those to its own tool. The answer says how
many strands are open and closed, what you closed, reopened, pinned or unpinned
in the pane, and which strands are pinned; a call that names no strand is
refused. Every other tool call passes through unchanged. The plugin only counts
the edits and subagent launches among them, for the request above.

**What it keeps:** of the conversation, a strand's log keeps the start of your
reply and, when the agent answered only that and did not update the strand
itself, the first line of its answer, which also becomes the strand's note: up
to 90 characters each. All of it is kept in the running session only. The
strands are gone after `/clear`, and when you resume the session later.

<details>
<summary><b>What the agent is told</b></summary>

- The tool's description asks for one strand per subject, and for the strands to
  be right before the agent answers: a question the task stops on, or a choice
  it gave you, waits on you, and a mere offer does not; what you called finished
  is closed, a new subject has its strand.
- The tool takes a list of strands: `id`, `title`, a one-line `note`, the
  `handle` it already goes by (a PR or issue number), `waits`, `pull` (0 to 3)
  and `done`. A strand left out stays as it is.
- `/strands` answers "Strands pane opened."
- A prompt that opens with a strand's title in brackets is your reply in that
  strand, also when you type it in the chat.

</details>

<details>
<summary><b>Where it draws</b></summary>

The pane needs Claude Code 2.1.299 or later in the terminal and in VS Code, and
2.1.331 or later in the desktop app, where `/status` shows the version. On an
older one it stays blank.

- **Desktop app and VS Code:** cards with a timeline, as in the picture. In VS
  Code the title stands above the row, and an open strand's reply and actions
  below it.
- **Terminal:** the same rows as text, without the timeline.

</details>

<details>
<summary><b>Troubleshooting</b></summary>

- **`/strands` is unknown.** Check with `/plugin` that Chat Strands is installed
  and enabled, then start a new session.
- **`/strands` opens something else, or a pane that stays empty.** Another plugin
  has that command. Disable that plugin with `/plugin`, then start a new session.
- **The pane is blank.** Claude Code is older than the versions named above.
- **A strand is out of date.** The top of the pane says when any strand last
  changed, and each row when that strand did. Ask the agent to update it, or
  resolve it yourself.
- **An update does not arrive.** If you installed from this repository,
  `claude plugin update chat-strands@strands` takes the newest version; start a
  new session after it. Installed from Anthropic's directory, it updates by
  itself.

Something else: [open an issue](https://github.com/yurii-khi/chat-strands/issues).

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
