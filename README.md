# strands

A Claude Code plugin that shows a conversation as strands: one row per
subject, beside the chat, each with its own reply box.

A long session holds many subjects at once, and a linear chat makes both
sides find them again by scrolling. Here the agent keeps a short list of
the subjects it is carrying, and the person answers each one where it
sits.

## What it does

- The agent declares strands through a tool, `mcp__strands__update`: an
  id, a title, a one-line note, the handle it already goes by (a PR or
  issue number), whether it waits on the person, and how hard it pulls
  (0 to 3).
- `/strands` opens the pane. Strands that wait on the person come first,
  then the ones either side lifted.
- Each strand has a reply box. A reply is submitted as the person's own
  prompt, opened with `[title]`, so a short answer carries its subject.
- The box at the top sends a thought that belongs to no strand.
- **Resolve** closes a strand. The agent is told with the next prompt.
- **N closed** shows or hides the closed strands, dimmed, newest
  first. **Reopen** puts one back as it was; the agent is told the
  same way, and can still close it.
- **Pin** lifts a strand from the person's side. The pane says who
  lifted each one.

## Where it draws

The terminal, the desktop app and the VS Code extension. VS Code draws
nothing over a strand's row, so there its title stands above the row and
an open strand's reply and actions below it.

## Install

At the prompt of a terminal session:

```
/plugin install strands --marketplace agent-grade/strands
```

From a shell:

```sh
claude plugin install strands --marketplace agent-grade/strands
```

In the desktop app: click + next to the prompt box, then Plugins, Add marketplace with
`agent-grade/strands`, then Add plugin.

Then `/strands`, and ask the agent to keep the pane current.

## Try it from a clone

```sh
claude --plugin-dir /path/to/strands
```

## Develop

```sh
claude plugin validate .
claude plugin test .
```

Every release bumps `version` in `.claude-plugin/plugin.json`. Installed copies
update only when that string changes, whatever was pushed since.

Work lands on `dev`. A release bumps the version on `dev`, fast-forwards `main`
to it, and tags `vX.Y.Z` there.

## Status

Early. The API it builds on is early access and moves between releases.
