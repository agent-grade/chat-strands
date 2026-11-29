import { expect, mock, test } from 'claude-code/testing'

import { TITLE_CHARS, axis, cut, row, ticksOf } from '../hooks/row'

const PANE = {
  plugin: 'strands',
  component: 'Pane',
  requestId: 'strands',
  props: {
    title: 'Strands',
    isFocused: false,
    bodyColumns: 40,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

const TOOL = 'mcp__strands__update'
const SURFACES = ['terminal', 'desktop', 'vscode', 'mobile'] as const
const OLD = {
  id: 'old',
  title: 'Old',
  note: '',
  pull: 0,
  isWaiting: false,
  isPinned: false,
  isDone: false,
}
const BARE = { ...OLD, id: 'bare', title: 'Bare', note: 'from yesterday' }
const STRAND = {
  id: 'release',
  title: 'Release',
  note: '',
  pull: 2,
  isWaiting: true,
  isPinned: false,
  isDone: false,
}

test('the agent opens strands and each draws as one row, on every surface', async ($, on) => {
  mock.clock(on)
  await $.tool.call({
    tool: TOOL,
    strands: [
      { id: 'release', title: 'Release', note: 'Needs a go.', waits: true, pull: 3 },
      { id: 'invoice', title: 'Invoice', note: 'Sent, waiting for payment.' },
    ],
  })

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })

    expect(await ui.find({ type: 'Text', text: /^1 waits on you · 2 open$/ })).toBeDefined()
    expect(await ui.find({ key: 'open:release' })).toBeDefined()
    expect(await ui.find({ key: 'open:invoice' })).toBeDefined()
    expect(await ui.find({ key: 'order:started' })).toBeDefined()
    expect(await ui.find({ key: 'order:pull' })).toBeDefined()

    if (surface === 'terminal') {
      expect(await ui.find({ type: 'Svg' })).toBeUndefined()
      expect(await ui.find({ type: 'Text', text: /^Release$/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /^waits on you$/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /^▂▄▆$/ })).toBeDefined()
    } else {
      const alts = (await ui.findAll({ type: 'Svg' })).map(one => String(one.props.alt))

      expect(alts).toHaveLength(3)
      expect(alts[0]).toMatch(/^From \d\d:\d\d to \d\d:\d\d$/)
      expect(alts[1]).toMatch(/^Release, waits on you, lifted by the agent, pull 3 of 3, 1 event/)
      expect(alts[2]).toMatch(/^Invoice, pull 0 of 3, 1 event/)
    }

    await ui.unmount()
  }
})

test('closed strands show no controls, and opening one closes the other', async ($, on) => {
  mock.clock(on)
  await $.tool.call({
    tool: TOOL,
    strands: [
      { id: 'a', title: 'Alpha', note: 'first note' },
      { id: 'b', title: 'Beta' },
    ],
  })

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })

    for (const control of ['reply', 'resolve', 'pin']) {
      expect(await ui.find({ key: `${control}:a` })).toBeUndefined()
      expect(await ui.find({ key: `${control}:b` })).toBeUndefined()
    }

    await ui.press({ key: 'open:a' })
    expect(await ui.find({ key: 'reply:a' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^first note$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^ME$/ })).toBeDefined()

    await ui.press({ key: 'open:b' })
    expect(await ui.find({ key: 'reply:a' })).toBeUndefined()
    expect(await ui.find({ key: 'resolve:b' })).toBeDefined()

    await ui.press({ key: 'open:b' })
    expect(await ui.find({ key: 'resolve:b' })).toBeUndefined()
    await ui.unmount()
  }
})

test('the log keeps the last eight events, the reply marked as the person', async ($, on) => {
  mock.clock(on)
  on('prompt.submit', (_, e) => ({ text: e.text }))

  for (let at = 1; at <= 9; at += 1) {
    await $.tool.call({ tool: TOOL, strands: [{ id: 'a', title: 'Alpha', note: `note ${at}` }] })
  }

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  await ui.press({ key: 'open:a' })
  await ui.input({ key: 'reply:a', text: 'ship it' })

  expect(await ui.find({ type: 'Text', text: /^note 2$/ })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /^note 3$/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^ship it$/ })).toBeDefined()
  expect((await ui.findAll({ type: 'Text', text: /^YOU$/ })).map(one => one.props.weight)).toEqual(['bold'])
  await ui.unmount()
})

test('a new strand logs its note, or what it opened with, never a change from nothing', async ($, on) => {
  mock.clock(on)
  await $.tool.call({
    tool: TOOL,
    strands: [
      { id: 'a', title: 'Alpha', waits: false, pull: 0 },
      { id: 'b', title: 'Beta', waits: true },
      { id: 'c', title: 'Gamma', note: 'set up' },
    ],
  })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const lineOf = async (id: string) => {
    await ui.press({ key: `open:${id}` })

    return (await ui.findAll({ type: 'Text' })).map(one => one.text).filter(text => /^(no longer waits|pull 0|waits on you|set up)$/.test(text))
  }

  expect(await lineOf('a')).toEqual([])
  expect(await lineOf('b')).toEqual(['waits on you'])
  expect(await lineOf('c')).toEqual(['set up'])
  await ui.unmount()
})

test('the order buttons sort by start or by pull', async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })

  await $.tool.call({ tool: TOOL, strands: [{ id: 'old', title: 'Old' }] })
  await clock.advance(60_000)
  await $.tool.call({ tool: TOOL, strands: [{ id: 'hot', title: 'Hot', waits: true }] })

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const order = async () =>
    (await ui.findAll({ type: 'Button' }))
      .map(one => one.key)
      .filter(key => key?.startsWith('open:'))

  expect(await order()).toEqual(['open:hot', 'open:old'])
  await ui.press({ key: 'order:started' })
  expect(await order()).toEqual(['open:old', 'open:hot'])
  await ui.press({ key: 'order:pull' })
  expect(await order()).toEqual(['open:hot', 'open:old'])
  await ui.unmount()
})

test('a strand stored without events gets a lane, and old events read as no text', async ($, on) => {
  mock.clock(on, { now: 1_000_000 })
  on('command.register', () => ({ value: { command: 'strands' } }))
  on('tool.register', () => ({ value: { tool: TOOL } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('state.get', async (_, e, next) => {
    const stored = await next(e)

    if (stored.value?.value !== undefined) {
      return stored
    }

    if (e.key === 'list') {
      return { value: { value: { shape: 'strands-1', value: [OLD, BARE] }, version: stored.value?.version ?? 0 } }
    }

    return e.key === 'touches'
      ? { value: { value: { shape: 'touches-1', value: { old: [{ at: 900_000, by: 'agent' }] } }, version: stored.value?.version ?? 0 } }
      : stored
  })

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const alts = (await ui.findAll({ type: 'Svg' })).map(one => String(one.props.alt))

  expect(alts.slice(1)).toEqual([
    expect.stringMatching(/^Old, .*1 event, last \d\d:\d\d, 0 by you$/),
    expect.stringMatching(/^Bare, .*1 event, last \d\d:\d\d, 0 by you$/),
  ])
  await ui.press({ key: 'open:bare' })
  expect(await ui.find({ type: 'Text', text: /^from yesterday$/ })).toBeDefined()
  await ui.press({ key: 'open:old' })
  expect(await ui.find({ type: 'Text', text: /^ME$/ })).toBeDefined()
  await ui.unmount()
})

test('a reply goes out as the person, addressed to its strand', async ($, on) => {
  mock.clock(on)
  const sent: string[] = []
  on('prompt.submit', (_, e) => {
    sent.push(e.text)

    return { text: e.text }
  })

  await $.tool.call({ tool: TOOL, strands: [{ id: 'release', title: 'Release' }] })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })

    await ui.press({ key: 'open:release' })
    await ui.input({ key: 'reply:release', text: 'ship it' })
    await ui.input({ key: 'new', text: 'something else' })
    await ui.press({ key: 'open:release' })
    await ui.unmount()
  }

  expect(sent).toEqual([
    '[Release] ship it',
    'something else',
    '[Release] ship it',
    'something else',
  ])
})

test('Resolve closes a strand and the next prompt tells the agent', async ($, on) => {
  mock.clock(on)
  const told: string[] = []
  on('prompt.submit', (_, e) => {
    told.push(...(e.context ?? []))

    return { text: e.text }
  })

  await $.tool.call({
    tool: TOOL,
    strands: [
      { id: 'invoice', title: 'Invoice' },
      { id: 'release', title: 'Release' },
    ],
  })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  await ui.press({ key: 'open:invoice' })
  await ui.press({ key: 'resolve:invoice' })
  expect(await ui.find({ key: 'open:invoice' })).toBeUndefined()
  expect(await ui.find({ key: 'reply:release' })).toBeUndefined()
  expect((await ui.find({ type: 'Text', text: /closed/ }))?.text).toBe('1 closed')

  await $.prompt.submit({ text: 'typed' })
  await $.prompt.submit({ text: 'typed again' })

  expect(told).toEqual(['The person closed these strands in the Strands pane: Invoice.'])

  await ui.press({ key: 'open:release' })
  await ui.press({ key: 'resolve:release' })
  await ui.unmount()

  const answer = await $.tool.call({
    tool: TOOL,
    strands: [{ id: 'next', title: 'Next' }],
  })

  expect(answer.result).toBe(
    '1 open, 2 closed. The person closed these strands in the Strands pane: Release.',
  )
})

test('a pinned strand rises above one the agent left low', async ($, on) => {
  mock.clock(on)
  await $.tool.call({
    tool: TOOL,
    strands: [
      { id: 'a', title: 'Alpha', pull: 1 },
      { id: 'b', title: 'Beta', pull: 0 },
    ],
  })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  await ui.press({ key: 'open:b' })
  await ui.press({ key: 'pin:b' })

  const alts = (await ui.findAll({ type: 'Svg' })).map(one => String(one.props.alt))

  expect(alts[1]).toMatch(/^Beta, lifted by you/)
  expect(await ui.find({ type: 'Text', text: /^pinned$/ })).toBeDefined()
  await ui.unmount()
})

test('a pin reaches the next typed prompt, and a pin undone says nothing', async ($, on) => {
  mock.clock(on)
  const told: string[] = []
  on('prompt.submit', (_, e) => {
    told.push(...(e.context ?? []))

    return { text: e.text }
  })

  await $.tool.call({
    tool: TOOL,
    strands: [
      { id: 'a', title: 'Alpha' },
      { id: 'b', title: 'Beta' },
    ],
  })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  await ui.press({ key: 'open:a' })
  await ui.press({ key: 'pin:a' })
  await ui.press({ key: 'open:b' })
  await ui.press({ key: 'pin:b' })
  await ui.press({ key: 'pin:b' })
  await $.prompt.submit({ text: 'typed' })
  await ui.press({ key: 'open:a' })
  await ui.press({ key: 'pin:a' })
  await $.prompt.submit({ text: 'typed again' })
  await $.prompt.submit({ text: 'and again' })
  await ui.unmount()

  expect(told).toEqual([
    'The person pinned these strands in the Strands pane: Alpha.',
    'The person unpinned: Alpha.',
  ])
})

test("the tool's answer lists the strands the person pinned", async ($, on) => {
  mock.clock(on)
  await $.tool.call({
    tool: TOOL,
    strands: [
      { id: 'a', title: 'Alpha' },
      { id: 'b', title: 'Beta' },
    ],
  })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  await ui.press({ key: 'open:b' })
  await ui.press({ key: 'pin:b' })
  await ui.unmount()

  const first = await $.tool.call({ tool: TOOL, strands: [{ id: 'a', note: 'moved' }] })
  const second = await $.tool.call({ tool: TOOL, strands: [{ id: 'a', note: 'again' }] })

  expect(first.result).toBe(
    '2 open, 0 closed. The person pinned these strands in the Strands pane: Beta. Pinned by the person: Beta.',
  )
  expect(second.result).toBe('2 open, 0 closed. Pinned by the person: Beta.')
})

test('a row cuts a long title, escapes it, and sizes the events by who made them', () => {
  const events = [
    { at: 0, by: 'agent', text: '' },
    { at: 50, by: 'person', text: '' },
    { at: 100, by: 'agent', text: '' },
  ] as const
  const long = row({ ...STRAND, title: 'Fish & chips <for> a title far too long to fit' }, [...events], 0, 100)
  const title = long.match(/<text class="title"[^>]*>([^<]*)<\/text>/)?.[1]

  expect(title).toBe('Fish &amp; chips &lt;for&gt; a ti…')
  expect([...cut('Fish & chips <for> a title far too long to fit', TITLE_CHARS)]).toHaveLength(TITLE_CHARS)
  expect(cut('Short', TITLE_CHARS)).toBe('Short')
  expect([...long.matchAll(/class="tint ring (agent|person)"[^>]*r="(\d+)"/g)].map(m => [m[1], m[2]])).toEqual([
    ['agent', '5'],
    ['person', '7'],
    ['agent', '5'],
  ])
  expect(long).toMatch(/viewBox="0 0 720 64"/)
  expect(long).not.toMatch(/<svg[^>]* width=/)
  expect(long).toMatch(/\.tint\{fill:hsl\(\d+,58%,44%\)\}/)
  expect(long).toMatch(/\.tint-line\{stroke:hsl\(\d+,58%,44%\)\}/)
  expect(long).toMatch(/@media \(prefers-color-scheme: dark\)\{.*\.tint\{fill:hsl\(\d+,62%,66%\)\}.*\.tint-line\{stroke:hsl\(\d+,62%,66%\)\}/)
  expect(long).toMatch(/class="tint arrow"/)
  expect(long).toMatch(/<text class="title"[^>]*clip-path="url\(#left\)"/)
  expect(row({ ...STRAND, isDone: true }, [...events], 0, 100)).not.toMatch(/class="tint arrow"/)
})

test('a row carries the chip only while the strand waits, and its pull as lit bars in one place', () => {
  const waiting = row(STRAND, [], 0, 100)
  const idle = row({ ...STRAND, isWaiting: false, pull: 0 }, [], 0, 100)

  expect(waiting).toMatch(/>waits on you</)
  expect(waiting).toMatch(/class="chip"/)
  expect(idle).not.toMatch(/waits on you/)
  expect(idle).not.toMatch(/class="chip"/)
  expect([...waiting.matchAll(/<rect class="(tint|off)"/g)].map(m => m[1])).toEqual(['tint', 'tint', 'off'])
  expect([...idle.matchAll(/<rect class="(tint|off)"/g)].map(m => m[1])).toEqual(['off', 'off', 'off'])
  expect([...waiting.matchAll(/<rect class="(?:tint|off)" x="([\d.]+)" y="([\d.]+)" width="4" height="(\d+)"/g)].map(m => [m[1], Number(m[2]) + Number(m[3])])).toEqual(
    [...idle.matchAll(/<rect class="(?:tint|off)" x="([\d.]+)" y="([\d.]+)" width="4" height="(\d+)"/g)].map(m => [m[1], Number(m[2]) + Number(m[3])]),
  )
  expect(waiting).not.toMatch(/<circle class="tint ring/)
})

test('the axis shows both ends under five minutes and five ticks past it', () => {
  expect(ticksOf(0, 4 * 60_000)).toHaveLength(2)
  expect(ticksOf(0, 10 * 60_000)).toHaveLength(5)
  expect([...axis(0, 10 * 60_000).matchAll(/<text /g)]).toHaveLength(5)
  expect(axis(0, 1)).toMatch(/viewBox="0 0 720 18"/)
})

test('a call with no strands is refused', async ($, on) => {
  mock.clock(on)
  const answer = await $.tool.call({ tool: TOOL, strands: 'none' })

  expect(answer.deny).toMatch(/Give `strands`/)
})
