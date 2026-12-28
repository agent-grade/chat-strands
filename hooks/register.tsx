import { atom, read, update } from 'claude-code'
import type { BoxProps, CoreEngineInterface, Register } from 'claude-code'

import type { Order, Strand, Touch } from '../types'
import { CARD_GAP, CONTROLS_PAD, META_END, MIN_WIDTH, PAD_X, TITLE_MID, TITLE_X, axis, card, clean, clockOf, cut, header, hueAt, legend, liftOf, logOf, momentOf, rangeOf } from './draw'

const PANE = 'Strands'
const TOOL = 'mcp__chat-strands__update'
// The bottom box's words belong to no strand, and no strand's id is empty.
const NEW = ''

const DESCRIPTION = [
  'Keeps the Strands pane beside the chat current: one strand per subject this conversation holds.',
  'Call it when a subject opens, moves, starts or stops waiting on the person, and when it ends.',
  'Send it in the same message as another tool call while the turn has one left to make, else alone, before you answer; no call when no strand changes.',
  'What your answer will leave behind goes in before it: a question the task stops on sets `waits`, what the person called finished is `done`, a new subject has its strand even if it is only talk.',
  'Each strand has a stable `id` (a short slug you choose once and reuse), a `title` and a `note`.',
  '`handle`: the short name the subject already goes by, if it has one ("PR 218", "#154"); leave it out otherwise.',
  '`title`: a noun phrase of two to four words naming the subject as a person would say it aloud ("The release checklist", "PR 218"); no verbs, no status.',
  '`note`: one short line, under 60 characters, saying where it stands now, as an event or a state ("PR 321 opened", "Approved; yours to merge"); no "Next:", no reasons, no hashes unless the hash is the news.',
  'When the person\'s own words moved it, the note may quote them, short, in double quotes.',
  'One strand per subject: split it when the subject forks, close it with `done` when it ends.',
  '`waits` is true only when the person can act on it the moment they open the pane and that act moves it on: everything they need is there, nothing else is owed first (a review, someone else, a step of yours), and what they asked for is stuck without it, as when they have your options to pick from; a mere offer is not.',
  'Judge every flag again with each update, and let the note name the act ("Pick A or B", "Resolve the thread, then merge").',
  '`pull` is 0 to 3: how hard the strand pulls on you now.',
  'Strands you leave out are kept as they are.',
  'A task list or todo list shown under the message is not a strand: work that starts gets a strand as well.',
  'A prompt that opens with `[title]` is the person answering in that strand.',
  'A pinned strand is one the person lifted from their side; the answer lists them.',
].join(' ')

const SCHEMA = {
  type: 'object',
  properties: {
    strands: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          title: { type: 'string' },
          note: { type: 'string' },
          handle: { type: 'string' },
          waits: { type: 'boolean' },
          pull: { type: 'integer', minimum: 0, maximum: 3 },
          done: { type: 'boolean' },
        },
        required: ['id'],
      },
    },
  },
  required: ['strands'],
}

const list = atom({ plugin: 'chat-strands', key: 'list' } as const, [], {
  shape: 'strands-1',
})
const closed = atom({ plugin: 'chat-strands', key: 'closed' } as const, [], {
  shape: 'closed-1',
})
const pins = atom({ plugin: 'chat-strands', key: 'pins' } as const, {}, {
  shape: 'pins-1',
})
const touches = atom({ plugin: 'chat-strands', key: 'touches' } as const, {}, {
  shape: 'touches-1',
})
const opened = atom({ plugin: 'chat-strands', key: 'opened' } as const, [], {
  shape: 'opened-1',
})
const reopened = atom({ plugin: 'chat-strands', key: 'reopened' } as const, [], {
  shape: 'reopened-1',
})
const history = atom({ plugin: 'chat-strands', key: 'history' } as const, false)
const order = atom({ plugin: 'chat-strands', key: 'order' } as const, 'pull')
// The open strands in the order the pane shows them, which follows the sort only when it settles.
const places = atom({ plugin: 'chat-strands', key: 'places' } as const, [], {
  shape: 'places-1',
})
const drawn = atom({ plugin: 'chat-strands', key: 'drawn' } as const, 0)
const compacted = atom({ plugin: 'chat-strands', key: 'compacted' } as const, 0)

const TOUCHES_KEPT = 60
const TEXT_CHARS = 90
const MINUTE_MS = 60_000
const STALE_MS = 2 * 60 * 60 * 1000
// The calls that change something; Bash stays out, since a reading command and a writing one look alike.
const CHANGING = new Set(['Edit', 'Write', 'NotebookEdit', 'Agent'])
const UNTRACKED_CALLS = 2
const GUTTER = 2
const INDENT = GUTTER + 1
const CELL_PX = 8
// Pixels in one cell of Box height on the desktop pane, measured there; the one number to correct.
const CELL_H = 20
const TITLE_H = 22
const TITLE_TOP = (TITLE_MID - TITLE_H / 2) / CELL_H
const CONTROLS_BOTTOM = (CARD_GAP + CONTROLS_PAD) / CELL_H
const CONTROLS_SIDE = 2
const BARS = '▂▄▆'
const WAITS = 'waits on you'

type Engine = Pick<CoreEngineInterface, 'state' | 'clock'>
type Mark = { id: string; text: string }

const eventsOf = (marks: Record<string, Touch[]>, id: string): Touch[] =>
  (marks[id] ?? []).map(one => ({ ...one, text: one.text ?? '' }))

const lastAt = (marks: Record<string, Touch[]>, id: string): number =>
  Math.max(0, ...eventsOf(marks, id).map(mark => mark.at))

const touch = async ($: Engine, ids: Mark[], by: Touch['by'], isOnlyKnown = false) => {
  if (ids.length === 0) {
    return
  }

  const at = await $.clock.now()
  await update($, touches, now => ({
    ...now,
    ...Object.fromEntries(
      ids.filter(({ id }) => !isOnlyKnown || now[id] !== undefined).map(({ id, text }) => [
        id,
        [...(now[id] ?? []), { at, by, text: cut(clean(text), TEXT_CHARS) }].slice(-TOUCHES_KEPT),
      ]),
    ),
  }))
}

// Every object answers to some names of its own, "constructor" or "toString"; as an id, one would find that in place of a strand's.
const ownId = (id: string): string => (id in {} ? `${id}-` : id)

const backfill = async ($: Engine) => {
  const strands = await read($, list)
  const marks = await read($, touches)

  await touch(
    $,
    strands
      .filter(one => !one.isDone && (marks[one.id] ?? []).length === 0)
      .map(one => ({ id: one.id, text: one.note })),
    'agent',
  )
}

type Change = Partial<Omit<Strand, 'id' | 'isPinned'>> & { id: string }

const changesOf = (input: unknown): Change[] => {
  if (!Array.isArray(input)) {
    return []
  }

  return input.flatMap(one => {
    if (typeof one !== 'object' || one === null) {
      return []
    }

    const { id, title, note, handle, waits, pull, done } = one as Record<string, unknown>

    if (typeof id !== 'string' || clean(id) === '') {
      return []
    }

    const change: Change = { id: ownId(clean(id)) }

    if (typeof title === 'string') change.title = clean(title)
    if (typeof note === 'string') change.note = clean(note)
    if (typeof handle === 'string') change.handle = clean(handle)
    if (typeof waits === 'boolean') change.isWaiting = waits
    if (typeof done === 'boolean') change.isDone = done
    if (typeof pull === 'number') {
      change.pull = Math.max(0, Math.min(3, Math.round(pull)))
    }

    return [change]
  })
}

const textOf = (change: Change, was: Strand): string => {
  if (change.note !== undefined && change.note !== was.note) return change.note
  if (change.isDone === true) return 'closed'
  if (change.isWaiting !== undefined && change.isWaiting !== was.isWaiting) {
    return change.isWaiting ? 'waits on you' : 'no longer waits'
  }
  if (change.pull !== undefined && change.pull !== was.pull) return `pull ${change.pull}`

  return ''
}

const excerptOf = (answer: string): string =>
  (answer.split('\n').map(line => line.replace(/\*\*|`/g, '').replace(/^[\s#>*-]+/, '').trim()).find(line => line !== '') ?? '')

const fresh = (id: string): Strand => ({
  id,
  title: id,
  note: '',
  pull: 0,
  isWaiting: false,
  isPinned: false,
  isDone: false,
})

const merge = (strands: Strand[], changes: Change[]): Strand[] => {
  const next = [...strands]

  for (const change of changes) {
    const at = next.findIndex(one => one.id === change.id)

    if (at >= 0) {
      next[at] = { ...next[at], ...change } as Strand
    } else {
      next.push({ ...fresh(change.id), ...change })
    }
  }

  return next
}

const rank = (strand: Strand): number => (strand.isWaiting ? 100 : 0) + (strand.isPinned ? 10 : 0) + strand.pull

const byPull =
  (marks: Record<string, Touch[]>) =>
  (a: Strand, b: Strand): number =>
    rank(b) - rank(a) || lastAt(marks, b.id) - lastAt(marks, a.id)

const latestIn = (marks: Record<string, Touch[]>): number =>
  Math.max(0, ...Object.values(marks).flatMap(events => events.map(one => one.at)))

const startAt = (marks: Record<string, Touch[]>, id: string): number =>
  Math.min(...eventsOf(marks, id).map(mark => mark.at), latestIn(marks))

const sortedOpen = (strands: Strand[], marks: Record<string, Touch[]>, by: Order): Strand[] => {
  const open = strands.filter(one => !one.isDone)
  if (by === 'started') return open.sort((a, b) => startAt(marks, b.id) - startAt(marks, a.id))
  if (by === 'moved') return open.sort((a, b) => lastAt(marks, b.id) - lastAt(marks, a.id) || rank(b) - rank(a))

  return open.sort(byPull(marks))
}

// The words not sent yet, and the boxes typed in since the order last settled or was due to.
type Boxes = { drafts: Map<string, string>; typed: Set<string> }

// The cards under the person's hand: open, and with the keyboard in the pane or fresh words not sent.
const heldOf = (ids: string[], openedIds: string[], { drafts, typed }: Boxes, hasKeyboard: boolean): string[] =>
  ids.filter(id => openedIds.includes(id) && (hasKeyboard || (typed.has(id) && (drafts.get(id) ?? '').trim() !== '')))

// The strands that have a place keep it; one without enters below the one it follows in the sort, and below the held cards.
const placed = (strands: Strand[], sorted: Strand[], ids: string[], held: string[]): Strand[] => {
  const next = ids.flatMap(id => strands.filter(one => one.id === id))
  const floor = next.findLastIndex(one => held.includes(one.id)) + 1
  sorted.forEach((one, at) => {
    const below = at === 0 ? 0 : next.indexOf(sorted[at - 1] as Strand) + 1
    if (!next.includes(one)) next.splice(Math.max(below, floor), 0, one)
  })

  return next
}

// A strand that leaves the list folds.
const arrange = async ($: Engine, next: (now: string[]) => string[]) => {
  const before = await read($, places)
  const after = await update($, places, next)
  await update($, opened, now => now.filter(id => !before.includes(id) || after.includes(id)))
}

// A new or reopened strand gets its place and a closed one loses it, at the next settle if a card is held; no other moves.
const enter = async ($: Engine, held: string[]) => {
  const strands = await read($, list)
  const sorted = sortedOpen(strands, await read($, touches), await read($, order))
  await arrange($, now =>
    placed(strands, sorted, now, held).filter(one => !one.isDone || held.length > 0).map(one => one.id),
  )
}

// The pane takes the sort's order again.
const settle = async ($: Engine, boxes: Boxes) => {
  boxes.typed.clear()
  const sorted = sortedOpen(await read($, list), await read($, touches), await read($, order))
  await arrange($, () => sorted.map(one => one.id))
}

// Settles if it is time to, but a held card leaves that to the next time: with a change above it, or a move of its own, it
// drops the keyboard, and the next words would land in the chat.
const tidy = async ($: Engine & Pick<CoreEngineInterface, 'ui'>, boxes: Boxes, isTime: boolean) => {
  const panes = await $.ui.panes().catch(() => [])
  const held = heldOf(await read($, places), await read($, opened), boxes, panes.some(one => one.isFocused))
  if (isTime && held.length === 0) return settle($, boxes)
  if (isTime) boxes.typed.clear()
  await enter($, held)
}

const movedOf = (at: number, today: number): string => {
  const [day, time] = [momentOf(at, today), clockOf(at)]

  return `moved ${day === time ? time : `${day} ${time}`}`
}

const lineOf = (strand: Strand, marks: Record<string, Touch[]>, today: number): string =>
  [
    `${strand.id}: "${strand.title}"${strand.handle === undefined ? '' : ` (${strand.handle})`}`,
    strand.isWaiting ? 'waits on the person' : '',
    `pull ${strand.pull}`,
    strand.note,
    lastAt(marks, strand.id) === 0 ? '' : movedOf(lastAt(marks, strand.id), today),
  ]
    .filter(part => part !== '')
    .join(' · ')

const PALETTE = ['claude', 'suggestion', 'success', 'permission', 'planMode', 'merged'] as const

const themeOf = (id: string) =>
  PALETTE[[...id].reduce((sum, char) => sum + char.charCodeAt(0), 0) % PALETTE.length] ?? PALETTE[0]

const altOf = (strand: Strand, events: Touch[], isOpen: boolean, today: number): string => {
  const mine = events.filter(one => one.by === 'person').length
  const lift = liftOf(strand)
  const last = events.length === 0 ? '' : `, last ${momentOf(Math.max(...events.map(one => one.at)), today)}`

  return [
    strand.title,
    strand.handle ?? '',
    strand.isDone ? 'closed' : strand.isWaiting ? 'waits on you' : '',
    lift,
    `pull ${strand.pull} of 3`,
    `${events.length} ${events.length === 1 ? 'event' : 'events'}${last}, ${mine} by you`,
    ...(isOpen ? [strand.note, ...logOf(events).map(one => `${momentOf(one.at, today)} ${one.by === 'person' ? 'you' : 'me'}: ${one.text}`)] : []),
  ]
    .filter(part => part !== '')
    .join(', ')
}

const legendAltOf = (hasSummary: boolean): string =>
  `Filled dots are yours, hollow dots the agent’s${hasSummary ? '; a hatched stretch reaches the agent only as a summary' : ''}`

const countOf = (open: Strand[]): string => {
  const waiting = open.filter(one => one.isWaiting).length

  return `${waiting} ${waiting === 1 ? 'waits' : 'wait'} on you · ${open.length} open`
}

const titleOf = (strands: Strand[]): string => {
  const waits = strands.filter(one => !one.isDone && one.isWaiting).length

  return waits === 0 ? 'Strands' : `Strands · ${waits} ${waits === 1 ? 'wait' : 'waits'}`
}

type Sent = { text: string; id?: string; isFromPane: boolean; isOver: boolean }

type Shown = { title?: string }

const retitle = async ($: Engine & Pick<CoreEngineInterface, 'ui'>, pane: Shown) => {
  const title = titleOf(await read($, list))

  if (pane.title !== undefined && pane.title !== title) {
    pane.title = title
    await $.ui.open({ id: PANE, title })
  }
}

const ORDERS: { order: Order; label: string }[] = [
  { order: 'pull', label: 'how hard it pulls' },
  { order: 'started', label: 'when it started' },
  { order: 'moved', label: 'when it last moved' },
]

// A close and a reopen the agent has not heard of yet cancel out.
const queue = async ($: Engine, id: string, isClose: boolean) => {
  const without = (ids: string[]) => ids.filter(one => one !== id)
  const plus = (ids: string[]) => [...without(ids), id]

  if (isClose) {
    const isUndone = (await read($, reopened)).includes(id)
    await update($, reopened, without)
    if (!isUndone) await update($, closed, plus)
  } else {
    const isUndone = (await read($, closed)).includes(id)
    await update($, closed, without)
    if (!isUndone) await update($, reopened, plus)
  }
}

const doneByPerson = async ($: Parameters<typeof read>[0]) => {
  const closedIds = await read($, closed)
  const reopenedIds = await read($, reopened)
  const pinned = await read($, pins)

  if (closedIds.length === 0 && reopenedIds.length === 0 && Object.keys(pinned).length === 0) {
    return undefined
  }

  const strands = await read($, list)
  const titlesOf = (isIn: (one: Strand) => boolean) =>
    strands.filter(isIn).map(one => one.title).join('; ')
  const told = [
    ['The person closed these strands in the Strands pane', titlesOf(one => closedIds.includes(one.id))],
    ['The person reopened these strands in the Strands pane', titlesOf(one => reopenedIds.includes(one.id))],
    ['The person pinned these strands in the Strands pane', titlesOf(one => !one.isDone && pinned[one.id] === true)],
    ['The person unpinned', titlesOf(one => !one.isDone && pinned[one.id] === false)],
  ]
    .filter(([, titles]) => titles !== '')
    .map(([lead, titles]) => `${lead}: ${titles}.`)
  await update($, closed, () => [])
  await update($, reopened, () => [])
  await update($, pins, () => ({}))

  return told.length === 0 ? undefined : told.join(' ')
}

export const register: Register = on => {
  const boxes: Boxes = { drafts: new Map(), typed: new Set() }
  const { drafts } = boxes
  const write = (key: string, text: string) => {
    drafts.set(key, text)
    boxes.typed.add(key)
  }
  const sent = new Map<string, number>()
  const spent = new Set<string>()
  const day: { drawn?: string; timer?: { cancel: () => void } } = {}
  const pane: Shown = {}
  // The strand the running turn's prompt replied in, and whether a tool call has moved it since.
  const asked: { id?: string; isTouched: boolean; isRunning: boolean } = { isTouched: false, isRunning: false }
  // The prompts sent and not yet seen to start a turn, each with the strand it replies in.
  const waiting: Sent[] = []
  const remember = (text: string, id: string | undefined, isFromPane: boolean): Sent => {
    // With no turn running, what was sent over the last one went into it, or was dropped.
    if (!asked.isRunning) waiting.splice(0, waiting.length, ...waiting.filter(one => !one.isOver))
    const one = { text, id, isFromPane, isOver: asked.isRunning }
    waiting.push(one)

    return one
  }
  const forget = (one: Sent) => {
    const at = waiting.indexOf(one)
    if (at >= 0) waiting.splice(at, 1)
  }
  // A turn runs, or a reply queued from the pane is about to start one.
  const isTurnDue = () => asked.isRunning || waiting.some(one => one.isFromPane && one.isOver)
  const reminded = new Map<string, number>()
  // The open-strands list the agent was last given, so a quiet stretch adds nothing.
  const given = { list: '' }
  // The main loop's edits and subagent launches this turn, and whether the last turn owes a strand for them.
  const work = { calls: 0, isTracked: false, owed: 0 }
  const fieldOf = (key: string, base: string) => {
    const count = sent.get(key) ?? 0

    return count === 0 ? base : `${base}:${count}`
  }

  on('session.start', async ($, e, next) => {
    await $.tool.register({
      name: 'update',
      description: DESCRIPTION,
      inputSchema: SCHEMA,
      isDeferred: false,
    })
    await backfill($)
    // Strands from before the pane kept an order of its own have no places yet.
    await enter($, [])
    const strands = await read($, list)
    await update($, opened, now => now.filter(id => !strands.some(one => one.id === id && one.isDone)))
    day.timer?.cancel()
    day.timer = $.clock.every(MINUTE_MS, async () => {
      const today = new Date(await $.clock.now()).toDateString()
      if (day.drawn !== undefined && day.drawn !== today) await update($, drawn, n => n + 1)
    })
    // Refused when another plugin holds the name; the strands go on without it.
    await $.command
      .register({ name: 'strands', description: 'Show the conversation as strands in a pane' })
      .catch(() => undefined)

    return next(e)
  })

  // A clear or a resume leaves this module running over a conversation that heard none of it.
  on('session.end', async ($, e, next) => {
    given.list = ''
    waiting.length = 0
    reminded.clear()
    // A reply goes with its strand; a thought in none is still the person's to send.
    drafts.forEach((_, key) => key !== NEW && drafts.delete(key))
    Object.assign(work, { calls: 0, isTracked: false, owed: 0 })

    return next(e)
  })

  on('command.run', { command: 'strands' }, async $ => {
    await settle($, boxes)
    pane.title = titleOf(await read($, list))
    await $.ui.open({ id: PANE, title: pane.title })

    return { text: 'Strands pane opened.' }
  })

  on('tool.call', { tool: TOOL }, async ($, e) => {
    const changes = changesOf((e as { strands?: unknown }).strands)

    if (changes.length === 0) {
      return { deny: 'Give `strands`: a list of { id, title, note, waits, pull, done }.' }
    }

    const told = await doneByPerson($)
    const before = await read($, list)
    const moved = changes.flatMap(change => {
      const was = before.find(one => one.id === change.id)
      const isMoved =
        was === undefined ||
        Object.entries(change).some(([key, value]) => was[key as keyof Strand] !== value)

      return isMoved ? [{ id: change.id, text: textOf(change, was ?? fresh(change.id)) }] : []
    })
    const strands = await update($, list, now => merge(now, changes))
    work.calls = 0
    work.isTracked = true
    work.owed = 0
    if (changes.some(change => change.id === asked.id)) asked.isTouched = true
    await touch($, moved, 'agent')
    await backfill($)
    await tidy($, boxes, !isTurnDue())
    await retitle($, pane)
    const open = strands.filter(one => !one.isDone)
    const pinned = open.filter(one => one.isPinned).map(one => one.title)

    return {
      result: [
        `${open.length} open, ${strands.length - open.length} closed.`,
        told,
        pinned.length > 0 ? `Pinned by the person: ${pinned.join('; ')}.` : undefined,
      ]
        .filter(Boolean)
        .join(' '),
    }
  })

  on('tool.call', async ($, e, next) => {
    if (e.agentId === undefined && CHANGING.has(e.tool)) work.calls += 1

    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    if (e.command !== undefined) return next(e)

    const told = await doneByPerson($)
    const at = await $.clock.now()
    const open = (await read($, list)).filter(one => !one.isDone)
    const replied = open.find(one => e.text.startsWith(`[${one.title}]`))
    const remembered = remember(e.text, replied?.id, false)
    const text = e.text.slice((replied?.title.length ?? 0) + 2).trim()
    if (replied !== undefined && text !== '') await touch($, [{ id: replied.id, text }], 'person')

    const marks = await read($, touches)
    open.sort(byPull(marks))

    const stale = open.filter(
      one => one.pull > 0 && at - lastAt(marks, one.id) >= STALE_MS && at - (reminded.get(one.id) ?? -STALE_MS) >= STALE_MS,
    )
    stale.forEach(one => reminded.set(one.id, at))
    const staleLine =
      stale.length === 0
        ? undefined
        : `These strands have not moved for 2 hours: ${stale
            .map(one => `"${one.title}" since ${momentOf(lastAt(marks, one.id), at)}`)
            .join('; ')}. Update or close each with ${TOOL} in this turn.`
    const listed = open.map(one => lineOf(one, marks, at)).join('\n')
    const isChanged = listed !== given.list
    given.list = listed
    const block =
      isChanged || staleLine !== undefined
        ? [listed === '' ? 'No strands are open.' : `Open strands, by pull:\n${listed}`, staleLine]
            .filter(part => part !== undefined)
            .join('\n')
        : undefined
    const untrackedLine =
      work.owed === 0
        ? undefined
        : `Your last turn made ${work.owed} edits or subagent launches and moved no strand. Open or update a strand for that work with ${TOOL} in this turn.`
    work.owed = 0
    const context = [told, block, untrackedLine].filter((line): line is string => line !== undefined)

    const entered = await next(context.length === 0 ? e : { ...e, context: [...(e.context ?? []), ...context] })
    if (entered.drop !== undefined) forget(remembered)

    return entered
  })

  // A turn names the last prompt it took, and never takes a typed one together with one from the pane. If it took
  // more than one, its answer belongs to no one strand. A typed one may run ahead of those from the pane.
  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) {
      const before = waiting.splice(0, waiting.findIndex(one => one.text === e.text) + 1)
      const isFromPane = before.at(-1)?.isFromPane === true
      const taken = before.filter(one => one.isFromPane === isFromPane)
      if (!isFromPane) waiting.unshift(...before.filter(one => one.isFromPane))
      asked.id = taken.length === 1 ? taken[0]?.id : undefined
      asked.isTouched = false
      asked.isRunning = true
    }

    return next(e)
  })

  // An answer to a strand reply that never called the tool still reaches the strand.
  on('turn.complete', async ($, e, next) => {
    if (e.agentId === undefined) {
      work.owed = !work.isTracked && work.calls >= UNTRACKED_CALLS ? work.calls : 0
      work.calls = 0
      work.isTracked = false
      const { id, isTouched } = asked
      const text = excerptOf(e.answer)
      asked.isRunning = false

      if (id !== undefined && !isTouched && e.reason === 'answer' && text !== '') {
        // A clear can empty the strands in this very moment; the write sees it, a look before it would not.
        await touch($, [{ id, text }], 'agent', true)
        await update($, list, now => now.map(one => (one.id === id ? { ...one, note: cut(clean(text), TEXT_CHARS) } : one)))
      }
      await tidy($, boxes, !isTurnDue())
    }

    return next(e)
  })

  on('session.compact', async ($, e, next) => {
    const done = await next(e)

    if (e.agentId === undefined && e.trigger !== 'precompute' && done.messages !== undefined) {
      const at = await $.clock.now()
      await update($, compacted, () => at)
    }

    return done
  })

  on('ui.close', async ($, e, next) => {
    if (e.id === PANE) {
      pane.title = undefined
      day.drawn = undefined
    }

    return next(e)
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    pane.title = e.props.title
    const elements = $.ui.resolve(e)
    const { Box, Button, Input, Select, Text } = elements
    const Svg = e.surface !== 'terminal' && 'Svg' in elements ? elements.Svg : undefined
    await read($, drawn)
    const strands = await read($, list)
    const marks = await read($, touches)
    const sortBy = await read($, order)
    const summary = await read($, compacted)
    const latest = latestIn(marks)
    const startOf = (one: Strand) => startAt(marks, one.id)
    const lastOf = (one: Strand) => lastAt(marks, one.id)
    const openedIds = await read($, opened)
    const ids = await read($, places)
    const held = heldOf(ids, openedIds, boxes, e.props.isFocused)
    const open = sortedOpen(strands, marks, sortBy)
    const listed = placed(strands, open, ids, held)
    const isHistory = await read($, history)
    const gone = strands.filter(one => one.isDone && !listed.includes(one)).sort((a, b) => lastOf(b) - lastOf(a))
    const cards = [...listed, ...(isHistory ? gone : [])]
    const shown = new Set(openedIds.filter(id => cards.some(one => one.id === id)))
    const from = Math.min(...cards.map(startOf), latest)
    const indent = Svg === undefined ? INDENT : 0
    const width = Math.max(MIN_WIDTH, e.props.bodyColumns * CELL_PX)
    const today = await $.clock.now()
    day.drawn = new Date(today).toDateString()
    const frame = { from, to: latest, summary, width, today }
    const count = open.length === 0 ? 'No strands yet.' : countOf(open)
    // The last change the pane took in, never the clock, so a pane that stopped taking them in shows it.
    const updated = Math.max(latest, summary)
    const stamp = updated === 0 ? '' : `updated ${momentOf(updated, today)}`

    const renew = (key: string) => {
      sent.set(key, (sent.get(key) ?? 0) + 1)

      return update($, drawn, n => n + 1)
    }

    // Words the conversation did not take are back in their box, in sight, and out of the log.
    const giveBack = async (key: string, text: string) => {
      const said = cut(clean(text), TEXT_CHARS)
      await update($, touches, now => {
        const marks = now[key] ?? []
        const at = marks.findLastIndex(one => one.by === 'person' && one.text === said)

        return at < 0 ? now : { ...now, [key]: marks.toSpliced(at, 1) }
      })
      write(key, [text, drafts.get(key) ?? ''].filter(one => one !== '').join(' '))
      const isClosed = (await update($, list, now => [...now])).some(one => one.id === key && one.isDone)
      if (isClosed && !(await read($, places)).includes(key)) await update($, history, () => true)
      if (key !== NEW) await update($, opened, now => [...now.filter(one => one !== key), key])
      await renew(key)
    }

    // A second Enter, or a Resolve with it, can still come from a field already sent, before the next one is drawn in its place.
    const send = async (field: string, key: string, title: string | undefined, value: string) => {
      const text = value.trim()
      const entry = JSON.stringify([key, field, text])

      if (text === '' || spent.has(entry)) {
        return
      }

      spent.add(entry)
      drafts.delete(key)
      const prompt = title === undefined ? text : `[${title}] ${text}`
      const remembered = remember(prompt, title === undefined ? undefined : key, true)
      const entered = $.prompt
        .submit({
          text: prompt,
          asUser: true,
          consent: title === undefined ? 'Wrote a thought in the Strands pane' : `Replied in the strand "${title}"`,
        })
        .catch(() => ({ drop: 'failed' }))
      await renew(key)
      await touch($, title === undefined ? [] : [{ id: key, text }], 'person')
      void entered.then(({ drop }) => {
        if (drop === undefined) return undefined
        forget(remembered)

        return giveBack(key, text)
      })
    }

    const change = (id: string, to: Partial<Strand>) =>
      update($, list, now => now.map(one => (one.id === id ? { ...one, ...to } : one)))

    const toggle = (id: string) =>
      update($, opened, now => (now.includes(id) ? now.filter(one => one !== id) : [...now, id]))

    const picture = (source: string, alt: string) =>
      Svg === undefined ? null : (
        <Box flexGrow={1} flexShrink={1}>
          <Svg source={source} alt={alt} />
        </Box>
      )

    const opener = (strand: Strand) => (
      <Button
        key={`open:${strand.id}`}
        plain
        label={shown.has(strand.id) ? '▾' : '▸'}
        onPress={() => toggle(strand.id)}
      />
    )

    const replyField = (strand: Strand) => fieldOf(strand.id, `reply:${strand.id}`)
    const newField = fieldOf(NEW, 'new')

    const reply = (strand: Strand, field = replyField(strand)) => (
      <Input
        key={field}
        placeholder="Reply in this strand"
        submitLabel="send"
        value={drafts.get(strand.id) ?? ''}
        onInput={value => write(strand.id, value)}
        onSubmit={value => void send(field, strand.id, strand.title, value)}
      />
    )

    const pin = (strand: Strand) => (
      <Button
        key={`pin:${strand.id}`}
        label={strand.isPinned ? 'Unpin' : 'Pin'}
        onPress={async () => {
          await change(strand.id, { isPinned: !strand.isPinned })
          await update($, pins, ({ [strand.id]: queued, ...rest }) =>
            queued === undefined ? { ...rest, [strand.id]: !strand.isPinned } : rest,
          )
          await touch($, [{ id: strand.id, text: strand.isPinned ? 'unpinned' : 'pinned' }], 'person')
          await settle($, boxes)
        }}
      />
    )

    // A closed card still in the list keeps as many controls as it had, for the keyboard's sake.
    const actions = (strand: Strand, field = replyField(strand)) => strand.isDone ? [
      <Button
        key={`reopen:${strand.id}`}
        label="Reopen"
        onPress={async () => {
          void send(field, strand.id, strand.title, drafts.get(strand.id) ?? '')
          await change(strand.id, { isDone: false })
          await tidy($, boxes, false)
          await queue($, strand.id, false)
          await touch($, [{ id: strand.id, text: 'reopened' }], 'person')
          await retitle($, pane)
        }}
      />,
      ...(ids.includes(strand.id) ? [pin(strand)] : []),
    ] : [
      <Button
        key={`resolve:${strand.id}`}
        label="Resolve"
        onPress={async () => {
          await change(strand.id, { isDone: true })
          await arrange($, now => now.filter(one => one !== strand.id))
          await queue($, strand.id, true)
          await send(field, strand.id, strand.title, drafts.get(strand.id) ?? '')
          await touch($, [{ id: strand.id, text: 'resolved' }], 'person')
          await retitle($, pane)
        }}
      />,
      pin(strand),
    ]

    // The row's cells, a gap between each: the time shows only if the whole title still fits beside it.
    const timeFits = (strand: Strand) => {
      const cells = [GUTTER, 1, [...strand.title].length, strand.isWaiting && !strand.isDone ? WAITS.length : 0, BARS.length, 5]
        .filter(n => n > 0)

      return cells.reduce((sum, n) => sum + n + 1, -1) <= e.props.bodyColumns
    }

    const row = (strand: Strand) => (
      <Box flexDirection="column" gap={1}>
        <Box gap={1}>
          <Box width={GUTTER} flexShrink={0}>
            {opener(strand)}
          </Box>
          <Text color={strand.isDone ? 'inactive' : themeOf(strand.id)}>●</Text>
          <Box flexShrink={1}>
            <Text weight="bold" dimColor={strand.isDone} wrap="truncate-end">
              {strand.title}
            </Text>
          </Box>
          {strand.isWaiting && !strand.isDone && <Text color="warning">{WAITS}</Text>}
          <Box flexShrink={0}>
            <Text color={strand.isDone ? 'inactive' : themeOf(strand.id)}>{BARS.slice(0, strand.pull)}</Text>
            <Text color="inactive">{BARS.slice(strand.pull)}</Text>
          </Box>
          {lastOf(strand) > 0 && timeFits(strand) && (
            <Text dimColor tabular>
              {momentOf(lastOf(strand), today)}
            </Text>
          )}
        </Box>
        {shown.has(strand.id) && (
          <Box flexDirection="column" gap={1} width="100%" paddingLeft={INDENT}>
            {strand.note !== '' && <Text>{strand.note}</Text>}
            <Box flexDirection="column">
              {logOf(eventsOf(marks, strand.id)).map(one => (
                <Box gap={1}>
                  <Text mono dimColor tabular>
                    {momentOf(one.at, today)}
                  </Text>
                  <Box width={3} flexShrink={0}>
                    {one.by === 'person' ? (
                      <Text weight="bold" color="suggestion">
                        YOU
                      </Text>
                    ) : (
                      <Text dimColor>ME</Text>
                    )}
                  </Box>
                  <Text>{one.text}</Text>
                </Box>
              ))}
            </Box>
            <Box width="100%">
              <Box flexDirection="column" flexGrow={1}>
                {reply(strand)}
              </Box>
            </Box>
            <Box gap={1}>{actions(strand)}</Box>
          </Box>
        )}
      </Box>
    )

    // VS Code draws a `position: "absolute"` Box in the flow.
    const isFlow = e.surface === 'vscode'

    const cardOf = (strand: Strand) => {
      const isOpen = shown.has(strand.id)
      const drawing = picture(
        card(strand, hueAt(strands.findIndex(one => one.id === strand.id)), eventsOf(marks, strand.id), frame, isOpen, isFlow),
        altOf(strand, eventsOf(marks, strand.id), isOpen, today),
      )
      const title = (
        <Button key={`open:${strand.id}`} plain hover={{ underline: true }} onPress={() => toggle(strand.id)}>
          <Text size="heading" weight="semibold" dimColor={strand.isDone} wrap="truncate-end">
            {strand.title}
          </Text>
          <Text dimColor>{isOpen ? ' ▾' : ' ▸'}</Text>
        </Button>
      )
      const controls = (place: BoxProps) => (
        <Box {...place} gap={1} alignItems="center">
          <Box flexGrow={1} flexShrink={1}>
            {reply(strand)}
          </Box>
          {actions(strand)}
        </Box>
      )

      if (isFlow) {
        return (
          <Box key={`card:${strand.id}`} flexDirection="column" borderStyle="round" borderColor="#80808040">
            <Box paddingX={PAD_X / CELL_PX} paddingTop={0.5}>{title}</Box>
            <Box>{drawing}</Box>
            {isOpen && controls({ paddingX: PAD_X / CELL_PX, paddingBottom: 0.5 })}
          </Box>
        )
      }

      return (
        <Box key={`card:${strand.id}`}>
          {drawing}
          <Box position="absolute" top={TITLE_TOP} left={TITLE_X / CELL_PX} width={(META_END - TITLE_X) / CELL_PX}>
            {title}
          </Box>
          {isOpen && controls({ position: 'absolute', bottom: CONTROLS_BOTTOM, left: CONTROLS_SIDE, right: CONTROLS_SIDE })}
        </Box>
      )
    }

    return (
      <Box flexDirection="column" gap={1} width={e.props.bodyColumns}>
        <Box paddingLeft={indent} gap={2}>
          {Svg === undefined ? <Text dimColor>{count}</Text> : picture(header(count, width, updated, today), [count, stamp].filter(Boolean).join(' · '))}
          {Svg === undefined && stamp !== '' && <Text dimColor>{stamp}</Text>}
        </Box>
        {listed.length > 0 && (
          <Box gap={1} paddingLeft={indent} alignItems="center">
            <Text dimColor>Order by</Text>
            <Select
              key="order"
              options={ORDERS.map(one => ({ value: one.order, label: one.label }))}
              value={sortBy}
              onSelect={async value => {
                const picked = ORDERS.find(one => one.order === value)
                if (picked === undefined) return
                await update($, order, () => picked.order)
                await settle($, boxes)
              }}
            />
          </Box>
        )}
        {Svg !== undefined && cards.length > 0 && <Box>{picture(legend(summary > from, width), legendAltOf(summary > from))}</Box>}
        {Svg !== undefined && cards.length > 0 && (
          <Box>{picture(axis(from, latest, width, today), rangeOf(from, latest, today))}</Box>
        )}
        <Box flexDirection="column" gap={isFlow ? 1 : undefined}>{listed.map(Svg === undefined ? row : cardOf)}</Box>
        {gone.length > 0 && (
          <Box key="history-row" paddingLeft={indent}>
            <Button
              key="history"
              plain
              hover={{ underline: true }}
              onPress={async () => {
                if (!isHistory) {
                  await update($, opened, now => now.filter(id => !gone.some(one => one.id === id)))
                }
                await update($, history, now => !now)
              }}
            >
              <Text dimColor>{gone.length} closed</Text>
              <Text dimColor>{isHistory ? ' ▾' : ' ▸'}</Text>
            </Button>
          </Box>
        )}
        {isHistory && <Box flexDirection="column" gap={isFlow ? 1 : undefined}>{gone.map(Svg === undefined ? row : cardOf)}</Box>}
        <Box flexDirection="column" width="100%" paddingLeft={indent} paddingBottom="sm">
          <Input
            key={newField}
            placeholder="A new thought, in no strand"
            submitLabel="send"
            value={drafts.get(NEW) ?? ''}
            onInput={value => write(NEW, value)}
            onSubmit={value => void send(newField, NEW, undefined, value)}
          />
        </Box>
      </Box>
    )
  })
}
