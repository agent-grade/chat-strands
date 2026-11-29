import { atom, read, update } from 'claude-code'
import type { CoreEngineInterface, Register } from 'claude-code'

import type { Strand, Touch } from '../types'
import { HEIGHT, clockOf, lane, spark } from './lane'

const PANE = 'strands'
const TOOL = 'mcp__strands__update'
const NEW = 'new'

const DESCRIPTION = [
  'Keeps the Strands pane current: the subjects this conversation holds, as the person sees them beside the chat.',
  'Call it when a subject opens, when its state changes, when it starts or stops waiting on the person, and when it closes.',
  'Each strand has a stable `id` (a short slug you choose once and reuse), a `title` of a few words, and a one-line `note` saying where it stands.',
  '`waits` is true while it cannot move without the person. `pull` is 0 to 3: how hard the strand pulls on you now.',
  '`done` closes it. Strands you leave out are kept as they are.',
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

const list = atom({ plugin: 'strands', key: 'list' } as const, [], {
  shape: 'strands-1',
})
const closed = atom({ plugin: 'strands', key: 'closed' } as const, [], {
  shape: 'closed-1',
})
const pins = atom({ plugin: 'strands', key: 'pins' } as const, {}, {
  shape: 'pins-1',
})
const touches = atom({ plugin: 'strands', key: 'touches' } as const, {}, {
  shape: 'touches-1',
})
const drawn = atom({ plugin: 'strands', key: 'drawn' } as const, 0)

const TOUCHES_KEPT = 60
const CELL_PX = 8

type Engine = Pick<CoreEngineInterface, 'state' | 'clock'>

const touch = async ($: Engine, ids: string[], by: Touch['by']) => {
  if (ids.length === 0) {
    return
  }

  const at = await $.clock.now()
  await update($, touches, now => ({
    ...now,
    ...Object.fromEntries(
      ids.map(id => [id, [...(now[id] ?? []), { at, by }].slice(-TOUCHES_KEPT)]),
    ),
  }))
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

    const { id, title, note, waits, pull, done } = one as Record<string, unknown>

    if (typeof id !== 'string' || id === '') {
      return []
    }

    const change: Change = { id }

    if (typeof title === 'string') change.title = title
    if (typeof note === 'string') change.note = note
    if (typeof waits === 'boolean') change.isWaiting = waits
    if (typeof done === 'boolean') change.isDone = done
    if (typeof pull === 'number') {
      change.pull = Math.max(0, Math.min(3, Math.round(pull)))
    }

    return [change]
  })
}

const merge = (strands: Strand[], changes: Change[]): Strand[] => {
  const next = [...strands]

  for (const change of changes) {
    const at = next.findIndex(one => one.id === change.id)

    if (at >= 0) {
      next[at] = { ...next[at], ...change } as Strand
    } else {
      next.push({
        title: change.id,
        note: '',
        pull: 0,
        isWaiting: false,
        isPinned: false,
        isDone: false,
        ...change,
      })
    }
  }

  return next
}

const rank = (strand: Strand): number =>
  (strand.isWaiting ? 10 : 0) + Math.max(strand.pull, strand.isPinned ? 3 : 0)

const liftOf = (strand: Strand): string => {
  const isAgents = strand.pull >= 2

  if (strand.isPinned) {
    return isAgents ? 'lifted by both' : 'lifted by you'
  }

  return isAgents ? 'lifted by the agent' : ''
}

const PALETTE = [
  { theme: 'claude', hex: '#D97757' },
  { theme: 'suggestion', hex: '#5B8DEF' },
  { theme: 'success', hex: '#3FA672' },
  { theme: 'permission', hex: '#8C7BE8' },
  { theme: 'planMode', hex: '#3FAFA8' },
  { theme: 'merged', hex: '#B565D9' },
] as const
const BARS = '▂▄▆'

const colorOf = (id: string) =>
  PALETTE[[...id].reduce((sum, char) => sum + char.charCodeAt(0), 0) % PALETTE.length] ?? PALETTE[0]

const altOf = (marks: Touch[]): string => {
  const mine = marks.filter(one => one.by === 'person').length
  const last = clockOf(Math.max(...marks.map(one => one.at)))

  return `${marks.length} ${marks.length === 1 ? 'event' : 'events'}, last ${last}, ${mine} by you`
}

const ticksOf = (from: number, to: number, columns: number): string[] => {
  const count = columns >= 60 ? 5 : 3

  return Array.from({ length: count }, (_, at) => clockOf(from + ((to - from) * at) / (count - 1)))
}

const countOf = (open: Strand[]): string => {
  const waiting = open.filter(one => one.isWaiting).length

  return `${waiting} ${waiting === 1 ? 'waits' : 'wait'} on you · ${open.length} open`
}

const doneByPerson = async ($: Parameters<typeof read>[0]) => {
  const closedIds = await read($, closed)
  const pinned = await read($, pins)

  if (closedIds.length === 0 && Object.keys(pinned).length === 0) {
    return undefined
  }

  const strands = await read($, list)
  const titlesOf = (isIn: (one: Strand) => boolean) =>
    strands.filter(isIn).map(one => one.title).join('; ')
  const told = [
    ['The person closed these strands in the Strands pane', titlesOf(one => closedIds.includes(one.id))],
    ['The person pinned these strands in the Strands pane', titlesOf(one => !one.isDone && pinned[one.id] === true)],
    ['The person unpinned', titlesOf(one => !one.isDone && pinned[one.id] === false)],
  ]
    .filter(([, titles]) => titles !== '')
    .map(([lead, titles]) => `${lead}: ${titles}.`)
  await update($, closed, () => [])
  await update($, pins, () => ({}))

  return told.length === 0 ? undefined : told.join(' ')
}

export const register: Register = on => {
  const drafts = new Map<string, string>()

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'strands',
      description: 'Show the conversation as strands in a pane',
    })
    await $.tool.register({
      name: 'update',
      description: DESCRIPTION,
      inputSchema: SCHEMA,
      isDeferred: false,
    })

    return next(e)
  })

  on('command.run', { command: 'strands' }, async $ => {
    await $.ui.open({ id: PANE, title: 'Strands' })

    return { text: 'Strands pane opened.' }
  })

  on('tool.call', { tool: TOOL }, async ($, e) => {
    const changes = changesOf((e as { strands?: unknown }).strands)

    if (changes.length === 0) {
      return { deny: 'Give `strands`: a list of { id, title, note, waits, pull, done }.' }
    }

    const told = await doneByPerson($)
    const before = await read($, list)
    const moved = changes.filter(change => {
      const was = before.find(one => one.id === change.id)

      return was === undefined || Object.entries(change).some(([key, value]) => was[key as keyof Strand] !== value)
    })
    const strands = await update($, list, now => merge(now, changes))
    await touch($, moved.map(one => one.id), 'agent')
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

  on('prompt.submit', async ($, e, next) => {
    const told = await doneByPerson($)

    return told === undefined
      ? next(e)
      : next({ ...e, context: [...(e.context ?? []), told] })
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const elements = $.ui.resolve(e)
    const { Box, Button, Input, Text } = elements
    const Svg = 'Svg' in elements ? elements.Svg : undefined
    await read($, drawn)
    const strands = await read($, list)
    const marks = await read($, touches)
    const now = await $.clock.now()
    const open = strands
      .filter(one => !one.isDone)
      .map((one, at) => ({ one, at }))
      .sort((a, b) => rank(b.one) - rank(a.one) || a.at - b.at)
      .map(({ one }) => one)
    const closedCount = strands.length - open.length
    const times = open.flatMap(one => (marks[one.id] ?? []).map(mark => mark.at))
    const from = times.length > 0 ? Math.min(...times) : now
    const trackCells = Math.max(e.props.bodyColumns - 4, 8)
    const tint = (id: string) => (Svg === undefined ? colorOf(id).theme : colorOf(id).hex)

    const send = async (key: string, title: string | undefined, value: string) => {
      const text = value.trim()

      if (text === '') {
        return
      }

      drafts.delete(key)
      await update($, drawn, n => n + 1)
      await touch($, title === undefined ? [] : [key], 'person')
      void $.prompt.submit({
        text: title === undefined ? text : `[${title}] ${text}`,
        asUser: true,
      })
    }

    const change = (id: string, to: Partial<Strand>) =>
      update($, list, now => now.map(one => (one.id === id ? { ...one, ...to } : one)))

    return (
      <Box flexDirection="column" gap={1} width={e.props.bodyColumns}>
        <Text dimColor>{open.length === 0 ? 'No strands yet.' : countOf(open)}</Text>
        {times.length > 0 && (
          <Box justifyContent="space-between" paddingX={2}>
            {ticksOf(from, now, e.props.bodyColumns).map(tick => (
              <Text dimColor tabular>
                {tick}
              </Text>
            ))}
          </Box>
        )}
        <Box flexDirection="column" width="100%">
          <Input
            key={NEW}
            placeholder="A new thought, in no strand"
            submitLabel="send"
            value={drafts.get(NEW) ?? ''}
            onInput={value => void drafts.set(NEW, value)}
            onSubmit={value => void send(NEW, undefined, value)}
          />
        </Box>
        {open.map(strand => (
          <Box
            flexDirection="column"
            borderStyle="round"
            borderColor="subtle"
            padding={1}
            gap={1}
          >
            <Box flexDirection="column">
              <Box justifyContent="space-between" gap={1}>
                <Box gap={1} flexShrink={1}>
                  <Text color={tint(strand.id)}>●</Text>
                  <Text weight="bold" wrap="truncate-end">
                    {strand.title}
                  </Text>
                </Box>
                <Box flexShrink={0}>
                  <Text color={tint(strand.id)}>{BARS.slice(0, strand.pull)}</Text>
                  <Text color="inactive">{BARS.slice(strand.pull)}</Text>
                </Box>
              </Box>
              {(strand.isWaiting || liftOf(strand) !== '') && (
                <Box gap={1} flexWrap="wrap">
                  {strand.isWaiting && (
                    <Text color="warning" weight="bold" inverse>
                      {' waits on you '}
                    </Text>
                  )}
                  {liftOf(strand) !== '' && <Text dimColor>{liftOf(strand)}</Text>}
                </Box>
              )}
              {strand.note !== '' && <Text maxLines={2}>{strand.note}</Text>}
            </Box>
            {(marks[strand.id] ?? []).length > 0 &&
              (Svg === undefined ? (
                <Text color={tint(strand.id)} wrap="clip">
                  {spark(marks[strand.id] ?? [], from, now, trackCells)}
                </Text>
              ) : (
                <Svg
                  source={lane(marks[strand.id] ?? [], from, now, trackCells * CELL_PX, tint(strand.id), true)}
                  alt={altOf(marks[strand.id] ?? [])}
                  height={HEIGHT}
                />
              ))}
            <Box flexDirection="column" width="100%">
              <Input
                key={`reply:${strand.id}`}
                placeholder="Reply in this strand"
                submitLabel="send"
                value={drafts.get(strand.id) ?? ''}
                onInput={value => void drafts.set(strand.id, value)}
                onSubmit={value => void send(strand.id, strand.title, value)}
              />
            </Box>
            <Box gap={1}>
              <Button
                key={`resolve:${strand.id}`}
                label="Resolve"
                onPress={async () => {
                  await change(strand.id, { isDone: true })
                  await update($, closed, ids => [...ids, strand.id])
                  await touch($, [strand.id], 'person')
                }}
              />
              <Button
                key={`pin:${strand.id}`}
                label={strand.isPinned ? 'Unpin' : 'Pin'}
                onPress={async () => {
                  await change(strand.id, { isPinned: !strand.isPinned })
                  await update($, pins, ({ [strand.id]: queued, ...rest }) =>
                    queued === undefined ? { ...rest, [strand.id]: !strand.isPinned } : rest,
                  )
                  await touch($, [strand.id], 'person')
                }}
              />
            </Box>
          </Box>
        ))}
        {closedCount > 0 && <Text dimColor>{closedCount} closed</Text>}
      </Box>
    )
  })
}
