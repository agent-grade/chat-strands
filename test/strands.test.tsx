import { expect, mock, test } from 'claude-code/testing'

import { CARD_GAP, CONTROLS_H, FLOW_TOP, HEAD_H, META_END, axis, card, clockOf, cut, header, hueAt, legend, ticksOf, wrap } from '../hooks/draw'
import { PANE, TOOL, toolOf } from './kit'

type Mounted = {
  findAll: (query: { type: string }) => Promise<{ text: string; props: Record<string, unknown> }[]>
}

const unescape = (text: string) => text.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')

const drawnIn = async (ui: Mounted, pattern: RegExp): Promise<string[]> =>
  (await ui.findAll({ type: 'Svg' })).flatMap(one =>
    [...String(one.props.source).matchAll(pattern)].map(m => unescape(m.slice(1).join(' '))),
  )

const linesIn = async (ui: Mounted, surface: string): Promise<string[]> =>
  surface === 'terminal'
    ? (await ui.findAll({ type: 'Text' })).map(one => one.text)
    : drawnIn(ui, /<text class="(?:muted note|fg log)"[^>]*>([^<]*)<\/text>/g)

const whoIn = (ui: Mounted) => drawnIn(ui, /<text class="(c|muted) who"[^>]*>(ME|YOU)<\/text>/g)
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

    expect(await ui.find({ key: 'open:release' })).toBeDefined()
    expect(await ui.find({ key: 'open:invoice' })).toBeDefined()
    expect(await ui.find({ key: 'order' })).toBeDefined()

    if (surface === 'terminal') {
      expect(await ui.find({ type: 'Svg' })).toBeUndefined()
      expect(await ui.find({ type: 'Text', text: /^1 waits on you · 2 open$/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /^Release$/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /^waits on you$/ })).toBeDefined()
      expect(await ui.find({ type: 'Text', text: /^▂▄▆$/ })).toBeDefined()
    } else {
      const alts = (await ui.findAll({ type: 'Svg' })).map(one => String(one.props.alt))

      expect(alts).toHaveLength(5)
      expect(alts[0]).toBe('1 waits on you · 2 open')
      expect(alts[1]).toMatch(/^Filled dots are yours, hollow dots the agent/)
      expect(alts[2]).toMatch(/^From \d\d:\d\d to \d\d:\d\d$/)
      expect(alts[3]).toMatch(/^Release, waits on you, lifted by the agent, pull 3 of 3, 1 event/)
      expect(alts[4]).toMatch(/^Invoice, pull 0 of 3, 1 event/)
    }

    await ui.unmount()
  }
})

test('closed strands show no controls, and each card opens and closes on its own', async ($, on) => {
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
    expect(await linesIn(ui, surface)).toContain('first note')
    expect(surface === 'terminal' ? await ui.find({ type: 'Text', text: /^ME$/ }) : (await whoIn(ui))[0]).toBeDefined()

    await ui.press({ key: 'open:b' })
    expect(await ui.find({ key: 'reply:a' })).toBeDefined()
    expect(await ui.find({ key: 'resolve:b' })).toBeDefined()

    await ui.press({ key: 'open:b' })
    expect(await ui.find({ key: 'resolve:b' })).toBeUndefined()
    expect(await ui.find({ key: 'reply:a' })).toBeDefined()
    await ui.press({ key: 'open:a' })
    expect(await ui.find({ key: 'reply:a' })).toBeUndefined()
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

  const lines = await linesIn(ui, 'desktop')

  expect(lines).not.toContain('note 2')
  expect(lines).toContain('note 3')
  expect(lines).toContain('ship it')
  expect(lines).not.toContain('"ship it"')
  expect(await whoIn(ui)).toEqual([...Array.from({ length: 7 }, () => 'muted ME'), 'c YOU'])
  expect(await drawnIn(ui, /<text class="c who"[^>]*font-weight="(\d+)">YOU</g)).toEqual(['600'])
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
    const lines = await drawnIn(ui, /<text class="fg log"[^>]*>([^<]*)<\/text>/g)
    await ui.press({ key: `open:${id}` })

    return lines
  }

  expect(await lineOf('a')).toEqual([])
  expect(await lineOf('b')).toEqual(['waits on you'])
  expect(await lineOf('c')).toEqual(['set up'])
  await ui.unmount()
})

test('the order dropdown lists pull first, sorts by pull by default, and newest first by start when picked', async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })

  await $.tool.call({ tool: TOOL, strands: [{ id: 'hot', title: 'Hot', waits: true }] })
  await clock.advance(60_000)
  await $.tool.call({ tool: TOOL, strands: [{ id: 'new', title: 'New' }] })

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const order = async () =>
    (await ui.findAll({ type: 'Button' }))
      .map(one => one.key)
      .filter(key => key?.startsWith('open:'))

  const picked = async () => (await ui.find({ key: 'order' }))?.props.value

  expect(await order()).toEqual(['open:hot', 'open:new'])
  expect((await ui.find({ key: 'order' }))?.props.options).toEqual([
    { value: 'pull', label: 'how hard it pulls' },
    { value: 'started', label: 'when it started' },
    { value: 'moved', label: 'when it last moved' },
  ])
  expect(await picked()).toBe('pull')
  await ui.select({ key: 'order', value: 'started' })
  expect(await order()).toEqual(['open:new', 'open:hot'])
  expect(await picked()).toBe('started')
  await ui.select({ key: 'order', value: 'pull' })
  expect(await order()).toEqual(['open:hot', 'open:new'])
  await ui.unmount()
})

test('when it last moved puts the strand that moved last first, and ties go by pull', async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })

  await $.tool.call({
    tool: TOOL,
    strands: [
      { id: 'old', title: 'Old', pull: 0 },
      { id: 'mild', title: 'Mild', pull: 1 },
      { id: 'hot', title: 'Hot', pull: 3 },
    ],
  })
  await clock.advance(60_000)
  await $.tool.call({ tool: TOOL, strands: [{ id: 'old', note: 'Picked up again.' }] })

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const order = async () =>
    (await ui.findAll({ type: 'Button' }))
      .map(one => one.key)
      .filter(key => key?.startsWith('open:'))

  expect(await order()).toEqual(['open:hot', 'open:mild', 'open:old'])
  await ui.select({ key: 'order', value: 'moved' })
  expect(await order()).toEqual(['open:old', 'open:hot', 'open:mild'])
  await ui.unmount()
})

test('by pull, waits lead, then pins, then pull; equal pull goes by the last move, and the agent gets the same order', async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  const told: string[] = []
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('prompt.submit', (_, e) => {
    told.push(...(e.context ?? []))

    return { text: e.text }
  })

  await $.tool.call({
    tool: TOOL,
    strands: [
      { id: 'a', title: 'A', pull: 1 },
      { id: 'b', title: 'B', pull: 1 },
      { id: 'c', title: 'C', pull: 1 },
      { id: 'd', title: 'D', pull: 3 },
      { id: 'p', title: 'P', pull: 0 },
      { id: 'w', title: 'W', pull: 0, waits: true },
    ],
  })

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const order = async () =>
    (await ui.findAll({ type: 'Button' }))
      .map(one => one.key)
      .filter(key => key?.startsWith('open:'))

  await ui.press({ key: 'open:p' })
  await ui.press({ key: 'pin:p' })
  await ui.press({ key: 'open:p' })
  await clock.advance(60_000)
  await $.tool.call({ tool: TOOL, strands: [{ id: 'b', note: 'Moved.' }, { id: 'd', note: 'Moved.' }] })
  expect(await order()).toEqual(['open:w', 'open:p', 'open:d', 'open:b', 'open:a', 'open:c'])
  await ui.unmount()

  await $.prompt.submit({ text: 'next' })
  const listed = told.find(one => one.startsWith('Open strands'))?.split('\n').slice(1)

  expect(listed?.map(line => /^(\w+): "(\w+)"/.exec(line)?.slice(1).join(' '))).toEqual(['w W', 'p P', 'd D', 'b B', 'a A', 'c C'])
})

test('a strand stored without events gets a lane, and old events read as no text', async ($, on) => {
  mock.clock(on, { now: 1_000_000 })
  on('command.register', () => ({ value: { command: 'strands' } }))
  on('tool.register', (_, e) => ({ value: { tool: toolOf(e.name) } }))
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

  expect(alts.slice(3)).toEqual([
    expect.stringMatching(/^Bare, .*1 event, last \d\d:\d\d, 0 by you$/),
    expect.stringMatching(/^Old, .*1 event, last \d\d:\d\d, 0 by you$/),
  ])
  await ui.press({ key: 'open:bare' })
  expect(await linesIn(ui, 'desktop')).toContain('from yesterday')
  await ui.press({ key: 'open:bare' })
  await ui.press({ key: 'open:old' })
  expect(await whoIn(ui)).toEqual([])
  await ui.unmount()
})

test("on desktop and mobile the opener and the open card's controls sit over the card; VS Code places none", async ($, on) => {
  mock.clock(on)
  await $.tool.call({
    tool: TOOL,
    strands: [
      { id: 'a', title: 'Alpha' },
      { id: 'b', title: 'Beta' },
    ],
  })

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    const placed = async () =>
      (await ui.findAll({ type: 'Box' })).filter(one => one.props.position === 'absolute').length

    const isPlacing = surface === 'desktop' || surface === 'mobile'

    await ui.press({ key: 'open:a' })
    expect(await placed()).toBe(isPlacing ? 3 : 0)
    expect((await drawnIn(ui, /class="c dot" cx="21" cy="(37)"/g)).length > 0).toBe(surface === 'vscode')
    expect(await ui.find({ key: 'reply:a' })).toBeDefined()
    expect(await ui.find({ key: 'resolve:a' })).toBeDefined()
    expect(await ui.find({ key: 'pin:a' })).toBeDefined()
    await ui.press({ key: 'open:a' })
    expect(await placed()).toBe(isPlacing ? 2 : 0)
    await ui.unmount()
  }
})

test("on desktop the title is laid over the framed picture; on VS Code a translucent-bordered Box holds the title, the frameless picture, then one row of the reply and the strand's actions, a waiting or closed strand's too, none set to full width", async ($, on) => {
  mock.clock(on)
  await $.tool.call({
    tool: TOOL,
    strands: [
      { id: 'a', title: 'Alpha' },
      { id: 'w', title: 'Waits', waits: true },
      { id: 'd', title: 'Done', done: true },
    ],
  })

  const desktop = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const overlays = (await desktop.findAll({ type: 'Box' })).filter(one => one.props.position === 'absolute')

  expect(overlays.some(one => JSON.stringify(one.children).includes('open:a'))).toBe(true)
  expect((await desktop.find({ key: 'card:a' }))?.props.borderStyle).toBeUndefined()
  expect(await drawnIn(desktop, /<rect class="(card)"/g)).toHaveLength(2)
  await desktop.unmount()

  const vscode = await $.ui.mount({ ...PANE, surface: 'vscode' })

  await vscode.press({ key: 'history' })

  for (const [id, acts] of [['a', ['resolve', 'pin']], ['w', ['resolve', 'pin']], ['d', ['reopen']]] as const) {
    await vscode.press({ key: `open:${id}` })
    const cardBox = await vscode.find({ key: `card:${id}` })
    const drawn = JSON.stringify(cardBox?.children)
    const controls = [`reply:${id}`, ...acts.map(act => `${act}:${id}`)]
    const order = [`open:${id}`, '<svg', ...controls].map(mark => drawn.indexOf(mark))
    const row = JSON.stringify(cardBox?.children.at(-1))

    expect(row).not.toContain('flexDirection')
    expect(controls.every(mark => row.includes(mark))).toBe(true)

    expect(cardBox?.props.flexDirection).toBe('column')
    expect(cardBox?.props.borderStyle).toBe('round')
    expect(cardBox?.props.borderColor).toBe('#80808040')
    expect(order.every(at => at >= 0)).toBe(true)
    expect([...order].sort((x, y) => x - y)).toEqual(order)
    expect(drawn).not.toContain('"width":"100%"')
  }
  expect(await drawnIn(vscode, /class="on-chip status"[^>]*>([^<]*)</g)).toEqual(['waits on you'])
  expect(await drawnIn(vscode, /<rect class="(card)"/g)).toEqual([])
  await vscode.unmount()
})

test('on a drawn surface the title is the opener; the terminal keeps its glyph', async ($, on) => {
  mock.clock(on)
  await $.tool.call({ tool: TOOL, strands: [{ id: 'release', title: 'Release' }] })

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    const opener = await ui.find({ key: 'open:release' })

    expect(opener?.text).toBe(surface === 'terminal' ? '▸' : 'Release ▸')
    await ui.press({ key: 'open:release' })
    expect((await ui.find({ key: 'open:release' }))?.text).toBe(surface === 'terminal' ? '▾' : 'Release ▾')
    await ui.press({ key: 'open:release' })
    await ui.unmount()
  }
})

test('every card, collapsed or not, shows when its strand last moved; on the terminal the time yields before the title', async ($, on) => {
  const clock = mock.clock(on, { now: new Date(2026, 11, 9, 9, 0).getTime() })
  await $.tool.call({ tool: TOOL, strands: [{ id: 'release', title: 'Release', waits: true }] })
  await clock.advance(62 * MIN)
  await $.tool.call({ tool: TOOL, strands: [{ id: 'release', note: 'Tagged.' }] })
  await clock.advance(30 * MIN)

  for (const surface of SURFACES.filter(one => one !== 'terminal')) {
    const ui = await $.ui.mount({ ...PANE, surface })

    expect(await drawnIn(ui, /<text class="muted mono moved"[^>]*>([^<]*)<\/text>/g)).toEqual(['10:02'])
    await ui.press({ key: 'open:release' })
    expect(await drawnIn(ui, /<text class="muted mono moved"[^>]*>([^<]*)<\/text>/g)).toEqual(['10:02'])
    await ui.press({ key: 'open:release' })
    await ui.unmount()
  }

  // Gutter 2, dot 1, "Release" 7, "waits on you" 12, bars 3, time 5, and a gap between each: 35 columns.
  for (const [bodyColumns, shows] of [[35, true], [34, false]] as const) {
    const ui = await $.ui.mount({ ...PANE, surface: 'terminal', props: { ...PANE.props, bodyColumns } })

    expect(await ui.find({ type: 'Text', text: /^Release$/ })).toBeDefined()
    expect((await ui.find({ type: 'Text', text: /^10:02$/ })) !== undefined).toBe(shows)
    await ui.unmount()
  }
})

test('several cards stay open together, each with its own log, controls and draft', async ($, on) => {
  mock.clock(on)
  await $.tool.call({
    tool: TOOL,
    strands: [
      { id: 'a', title: 'Alpha', note: 'alpha note' },
      { id: 'b', title: 'Beta', note: 'beta note' },
    ],
  })

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })

    await ui.press({ key: 'open:a' })
    await ui.press({ key: 'open:b' })

    for (const id of ['a', 'b']) {
      expect(await ui.find({ key: `reply:${id}` })).toBeDefined()
      expect(await ui.find({ key: `resolve:${id}` })).toBeDefined()
    }
    expect(await linesIn(ui, surface)).toEqual(expect.arrayContaining(['alpha note', 'beta note']))

    await ui.input({ key: 'reply:a', text: 'for alpha', kind: 'change' })
    await ui.press({ key: 'open:a' })
    await ui.press({ key: 'open:a' })
    expect((await ui.find({ key: 'reply:a' }))?.props.value).toBe('for alpha')
    expect((await ui.find({ key: 'reply:b' }))?.props.value).not.toBe('for alpha')

    await ui.press({ key: 'open:a' })
    await ui.press({ key: 'open:b' })
    await ui.unmount()
  }
})

test('a reply goes out as the person, addressed to its strand', async ($, on) => {
  mock.clock(on)
  const sent: string[] = []
  on('prompt.submit', (_, e) => {
    sent.push(e.text)

    return { text: e.text }
  })

  await $.tool.call({ tool: TOOL, strands: [{ id: 'release', title: 'Release' }] })

  for (const [at, surface] of (['terminal', 'desktop'] as const).entries()) {
    const ui = await $.ui.mount({ ...PANE, surface })
    const reply = at === 0 ? 'reply:release' : `reply:release:${at}`
    const thought = at === 0 ? 'new' : `new:${at}`

    await ui.press({ key: 'open:release' })
    await ui.input({ key: reply, text: 'ship it' })
    await ui.input({ key: thought, text: 'something else' })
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

test('send clears the field it was typed in, by drawing a fresh one', async ($, on) => {
  mock.clock(on)
  on('prompt.submit', (_, e) => ({ text: e.text }))
  await $.tool.call({ tool: TOOL, strands: [{ id: 'release', title: 'Release' }] })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const values = async () => (await ui.findAll({ type: 'Input' })).map(one => one.props.value)

  await ui.press({ key: 'open:release' })
  await ui.input({ key: 'reply:release', text: 'ship it' })
  await ui.input({ key: 'new', text: 'something else' })

  expect(await ui.find({ key: 'reply:release' })).toBeUndefined()
  expect(await ui.find({ key: 'new' })).toBeUndefined()
  expect(await ui.find({ key: 'reply:release:1' })).toBeDefined()
  expect(await ui.find({ key: 'new:1' })).toBeDefined()
  expect((await values()).every(value => value === '' || value === undefined)).toBe(true)
  await ui.unmount()
})

test('what is typed in a field stays there, as it is typed, until it is sent or deleted', async ($, on) => {
  mock.clock(on)
  on('prompt.submit', (_, e) => ({ text: e.text }))
  await $.tool.call({ tool: TOOL, strands: [{ id: 'release', title: 'Release' }] })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const move = (note: string) => $.tool.call({ tool: TOOL, strands: [{ id: 'release', note }] })
  const fold = () => ui.press({ key: 'open:release' })
  const type = (key: string, text: string) => ui.input({ key, text, kind: 'change' })
  const values = async () => (await ui.findAll({ type: 'Input' })).map(one => one.props.value)

  await fold()
  expect(await values()).toEqual(['', ''])
  await type('reply:release', 'half')
  await type('new', 'a thou')
  await move('one')
  expect(await values()).toEqual(['half', 'a thou'])
  await type('reply:release', 'half a thou')
  await move('two')
  expect(await values()).toEqual(['half a thou', 'a thou'])

  await fold()
  await fold()
  await type('reply:release', 'half a thought')
  await move('three')
  expect(await values()).toEqual(['half a thought', 'a thou'])

  await type('new', '')
  await ui.input({ key: 'reply:release', text: 'half a thought' })
  await move('four')
  expect(await values()).toEqual(['', ''])
  await ui.unmount()
})

test('a redraw with nothing changed draws every field and button exactly as before', async ($, on) => {
  mock.clock(on)
  await $.tool.call({ tool: TOOL, strands: [{ id: 'release', title: 'Release', note: 'Needs a go.' }] })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const controls = async () =>
    JSON.stringify(
      [...(await ui.findAll({ type: 'Input' })), ...(await ui.findAll({ type: 'Button' })), ...(await ui.findAll({ type: 'Svg' }))].map(
        one => [one.key, Object.entries(one.props).filter(([, value]) => typeof value !== 'function')],
      ),
    )

  await ui.press({ key: 'open:release' })
  await ui.input({ key: 'reply:release', text: 'half', kind: 'change' })
  await ui.redraw()
  const before = await controls()
  await ui.redraw()
  await ui.redraw()

  expect(await controls()).toBe(before)
  await ui.unmount()
})

test('the pane is drawn from the events, not the clock, so time passing alone redraws nothing', async ($, on) => {
  const clock = mock.clock(on, { now: new Date(2026, 11, 6, 9, 0).getTime() })
  await $.tool.call({ tool: TOOL, strands: [{ id: 'release', title: 'Release' }] })
  await clock.advance(10 * 60_000)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const alts = (await ui.findAll({ type: 'Svg' })).map(one => String(one.props.alt))

  expect(alts[2]).toBe('From 09:00 to 09:00')
  await ui.unmount()
})

test('the header says when the pane last took in a change, a strand update or a compaction, never the clock', async ($, on) => {
  const clock = mock.clock(on, { now: new Date(2026, 11, 9, 9, 0).getTime() })
  const messages = [{ role: 'user', text: 'a summary', toolUses: [] }] as const
  on('session.compact', (_, e) => ({ messages: e.messages }))
  const stamps = async () => {
    const seen: (string | undefined)[] = []

    for (const surface of SURFACES) {
      const ui = await $.ui.mount({ ...PANE, surface })

      seen.push(
        surface === 'terminal'
          ? (await ui.find({ type: 'Text', text: /^updated / }))?.text
          : (await drawnIn(ui, /<text class="muted updated"[^>]*>([^<]*)<\/text>/g))[0],
      )
      await ui.unmount()
    }

    return [...new Set(seen)]
  }

  expect(await stamps()).toEqual([undefined])
  await $.tool.call({ tool: TOOL, strands: [{ id: 'release', title: 'Release' }] })
  await clock.advance(25 * MIN)
  expect(await stamps()).toEqual(['updated 09:00'])
  await $.tool.call({ tool: TOOL, strands: [{ id: 'release', note: 'Tagged.' }] })
  await clock.advance(5 * MIN)
  expect(await stamps()).toEqual(['updated 09:25'])
  await $.session.compact({ trigger: 'auto', messages: [...messages] })
  await clock.advance(60 * MIN)
  expect(await stamps()).toEqual(['updated 09:30'])

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  expect(String((await ui.findAll({ type: 'Svg' }))[0]?.props.alt)).toBe('0 wait on you · 1 open · updated 09:30')
  await ui.unmount()
})

test('Resolve closes a strand and the next prompt tells the agent', async ($, on) => {
  mock.clock(on)
  const told: string[] = []
  on('prompt.submit', (_, e) => {
    told.push(...(e.context ?? []).filter(one => one.startsWith('The person')))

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

test('Resolve sends what the reply box holds, then closes; with the box empty it only closes', async ($, on) => {
  mock.clock(on)
  const sent: { text: string; context: string[] }[] = []
  on('prompt.submit', (_, e) => {
    sent.push({ text: e.text, context: [...(e.context ?? [])] })

    return { text: e.text }
  })

  await $.tool.call({
    tool: TOOL,
    strands: [
      { id: 'release', title: 'Release' },
      { id: 'invoice', title: 'Invoice' },
    ],
  })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })

  await ui.press({ key: 'open:release' })
  await ui.input({ key: 'reply:release', text: 'ship it', kind: 'change' })
  await ui.press({ key: 'resolve:release' })
  await ui.press({ key: 'open:invoice' })
  await ui.input({ key: 'reply:invoice', text: '   ', kind: 'change' })
  await ui.press({ key: 'resolve:invoice' })
  await ui.unmount()

  expect(sent.map(one => one.text)).toEqual(['[Release] ship it'])

  const answer = await $.tool.call({ tool: TOOL, strands: [{ id: 'next', title: 'Next' }] })

  expect(answer.result).toBe('1 open, 2 closed. The person closed these strands in the Strands pane: Release; Invoice.')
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

  expect(alts[3]).toMatch(/^Beta, lifted by you/)
  expect(await linesIn(ui, 'desktop')).toContain('pinned')
  await ui.unmount()
})

test('a pin reaches the next typed prompt, and a pin undone says nothing', async ($, on) => {
  mock.clock(on)
  const told: string[] = []
  on('prompt.submit', (_, e) => {
    told.push(...(e.context ?? []).filter(one => one.startsWith('The person')))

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

test('a compaction of the conversation hatches the lanes before it', async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  const messages = [{ role: 'user', text: 'a summary', toolUses: [] }] as const
  on('session.compact', (_, e) => ({ messages: e.messages }))

  await $.tool.call({ tool: TOOL, strands: [{ id: 'a', title: 'Alpha', handle: '#12' }] })
  await clock.advance(60_000)
  await $.session.compact({ trigger: 'precompute', messages: [...messages] })

  const before = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const sources = async (ui: Mounted) => (await ui.findAll({ type: 'Svg' })).map(one => String(one.props.source))

  expect((await sources(before)).join('')).not.toMatch(/class="summary"|reaches the agent/)
  await before.unmount()

  await $.session.compact({ trigger: 'auto', messages: [...messages] })
  await clock.advance(60_000)

  const after = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const [, shown, , lane] = await sources(after)

  expect(shown).toMatch(/reaches the agent only as a summary/)
  expect(lane).toMatch(/<rect class="summary"[^>]*fill="url\(#hatch\)"/)
  expect(lane).toMatch(/>#12</)
  await after.unmount()
})

const WIDTH = 944
const HUE = 28
const T = new Date(2026, 11, 6, 9, 0).getTime()
const MIN = 60_000
const SPAN = { from: T, to: T + 100 * MIN, summary: 0, width: WIDTH }

test('a card leaves its title to the pane, and tells who made each event by fill alone, every mark one size', () => {
  const events = [
    { at: T + 0 * MIN, by: 'agent', text: '' },
    { at: T + 50 * MIN, by: 'person', text: '' },
    { at: T + 80 * MIN, by: 'agent', text: '' },
  ] as const
  const long = card({ ...STRAND, title: 'Fish & chips <for> a title far too long to fit' }, HUE, [...events], SPAN)
  const done = card({ ...STRAND, isDone: true }, HUE, [...events], SPAN)
  const spanEnd = (drawn: string) => Number(drawn.match(/class="c-line span"[^>]*x2="([\d.]+)"/)?.[1])

  expect(long).not.toMatch(/Fish|class="fg title"/)
  expect([...cut('abcdefghijklmnopqrstuvwxyz', 10)]).toHaveLength(10)
  expect(cut('Short', 10)).toBe('Short')
  expect([...long.matchAll(/class="(c ring|hollow) (agent|person)"[^>]*r="([\d.]+)" stroke-width="([\d.]+)"/g)].map(m => m.slice(1))).toEqual([
    ['hollow', 'agent', '6.25', '1.5'],
    ['c ring', 'person', '8', '2'],
    ['hollow', 'agent', '6.25', '1.5'],
  ])
  expect(long).not.toMatch(/class="(?:on-chip|c) count"/)
  expect(long).toMatch(new RegExp(`viewBox="0 0 ${WIDTH} ${HEAD_H + CARD_GAP}"`))
  expect(long).toMatch(new RegExp(`<rect class="card"[^>]*height="${HEAD_H - 1}"`))
  expect(long).not.toMatch(/<svg[^>]* width=/)
  expect(long).toMatch(/\.card\{fill:#ffffff;stroke:#d9dee6\}.*\.c\{fill:hsl\(\d+,58%,44%\)\}.*\.ct\{fill:hsl\(\d+,58%,90%\)\}/)
  expect(long).toMatch(
    /@media \(prefers-color-scheme: dark\)\{\.card\{fill:#1a1e26;stroke:#2c333f\}.*\.c\{fill:hsl\(\d+,62%,66%\)\}.*\.ct\{fill:hsl\(\d+,62%,22%\)\}.*\}/,
  )
  expect(long).toMatch(/class="c arrow"/)
  expect(done).not.toMatch(/class="c arrow"/)
  expect(spanEnd(long)).toBeGreaterThan(spanEnd(done))
})

test('a card carries a handle badge, a status word (one-colour chip while it waits) and its pull as lit bars in one place', () => {
  const waiting = card({ ...STRAND, handle: 'PR 218' }, HUE, [], SPAN)
  const idle = card({ ...STRAND, isWaiting: false, pull: 0 }, HUE, [], SPAN)
  const pinned = card({ ...STRAND, isWaiting: false, isPinned: true }, HUE, [], SPAN)
  const bars = (drawn: string) => [...drawn.matchAll(/<rect class="(c|off) bar"[^>]*y="([\d.]+)" width="4" height="(\d+)"/g)]

  expect(waiting).toMatch(/<rect class="ct"[^>]*\/><text class="fg mono handle"[^>]*>PR 218</)
  expect(idle).toMatch(/<rect class="dash"[^>]*stroke-dasharray="3 2"\/><text class="muted mono handle"[^>]*>no handle</)
  expect([waiting, idle, pinned].map(one => one.match(/class="(?:muted|on-chip) status"[^>]*>([^<]*)</)?.[1])).toEqual([
    'waits on you',
    'open',
    'pinned',
  ])
  expect(bars(waiting).map(m => m[1])).toEqual(['c', 'c', 'off'])
  expect(bars(idle).map(m => m[1])).toEqual(['off', 'off', 'off'])
  expect(bars(waiting).map(m => Number(m[2]) + Number(m[3]))).toEqual([58.2, 58.2, 58.2])
  expect(waiting).not.toMatch(/class="c ring/)
  expect(waiting).toMatch(/<rect class="chip"[^>]*rx="9.5"\/><text class="on-chip status"[^>]*textLength="74.42"/)
  expect(waiting).not.toMatch(/font-weight/)
  expect(waiting).toMatch(/\.fg\{fill:(#\w+)\}.*\.chip\{fill:\1\}\.on-chip\{fill:#ffffff\}/)
  expect(card({ ...STRAND }, 210, [], SPAN).match(/\.chip\{[^}]*\}/g)).toEqual(waiting.match(/\.chip\{[^}]*\}/g))
  expect([idle, pinned].filter(one => one.includes('class="chip"'))).toEqual([])
})

test('in the flow layout the picture has no frame, a shorter lane keeps 4 units round its largest mark and lifts the time with it, above the lane only the margin under the time, the dot leads the badge line on the lane, a long handle still leaves the bars inside, and an open card keeps no room for controls', () => {
  const flow = card({ ...STRAND, handle: 'x'.repeat(20), pull: 3 }, HUE, [], SPAN, false, true)
  const bars = [...flow.matchAll(/class="(?:c|off) bar" x="([\d.]+)"/g)].map(m => Number(m[1]))
  const lastBar = Math.max(...bars)
  const heightOf = (drawn: string) => Number(drawn.match(/viewBox="0 [\d.]+ \d+ ([\d.]+)"/)?.[1])
  const logged = [{ at: T, by: 'agent', text: 'started' }] as const
  const bare = card(STRAND, HUE, [{ ...logged[0], text: '' }], SPAN, true, true)
  const told = card(STRAND, HUE, [...logged], SPAN, true, true)
  const desktop = card(STRAND, HUE, [...logged], SPAN, true)
  const laneIn = (drawn: string) => (drawn.match(/<rect class="soft" x="[\d.]+" y="([\d.]+)" width="[\d.]+" height="([\d.]+)"/) ?? []).slice(1).map(Number)
  const movedIn = (drawn: string) => Number(drawn.match(/class="muted mono moved"[^>]*y="([\d.]+)"/)?.[1])
  const [laneY = 0, laneH = 0] = laneIn(bare)
  const [desktopY = 0, desktopH = 0] = laneIn(desktop)

  expect(flow).not.toMatch(/class="card"/)
  expect(flow).toMatch(/class="c dot" cx="21" cy="37" r="6"/)
  expect(flow).toMatch(/<g transform="translate\(21.6 -14.2\)">/)
  expect(bars).toHaveLength(3)
  expect(21.6 + lastBar + 4).toBeLessThanOrEqual(META_END)
  expect(flow).toMatch(/>x{10}…</)
  expect([laneY + laneH / 2, laneH / 2 - 9]).toEqual([37, 4])
  expect(laneH).toBeLessThan(desktopH)
  expect(movedIn(bare) - laneY - laneH).toBe(movedIn(desktop) - desktopY - desktopH)
  expect(bare).toMatch(new RegExp(`viewBox="0 ${FLOW_TOP} ${WIDTH} `))
  expect(laneY - FLOW_TOP).toBe(FLOW_TOP + heightOf(bare) - movedIn(bare))
  expect(bare).not.toMatch(/class="line"/)
  expect(Number(told.match(/<clipPath id="inner"><rect [^>]*height="([\d.]+)"/)?.[1])).toBe(FLOW_TOP + heightOf(told))
  expect(Math.round((heightOf(desktop) - heightOf(told)) * 100)).toBe((CONTROLS_H + CARD_GAP + FLOW_TOP + (desktopH - laneH) / 2) * 100)
})

test('the first event sits a fixed 20 units into the lane, the latest 20 short of its end, at any span', () => {
  for (const span of [2, 30, 600]) {
    const drawn = card(
      STRAND,
      HUE,
      [
        { at: T, by: 'agent', text: '' },
        { at: T + span * MIN, by: 'agent', text: '' },
      ],
      { ...SPAN, from: T, to: T + span * MIN },
    )
    const dots = [...drawn.matchAll(/class="hollow agent" cx="([\d.]+)"/g)].map(m => Number(m[1]))
    const lane = drawn.match(/<rect class="soft" x="([\d.]+)" y="[\d.]+" width="([\d.]+)"/)

    expect(dots[0]).toBe(Number(lane?.[1]) + 20)
    expect(dots[1]).toBe(Number(lane?.[1]) + Number(lane?.[2]) - 20)
  }
})

test('the pull bars sit the same gap after every status word or chip, as the badge sits before it', () => {
  const gaps = [
    { ...STRAND },
    { ...STRAND, isWaiting: false, isPinned: true },
    { ...STRAND, isWaiting: false, handle: 'PR 218' },
  ].map(strand => {
    const drawn = card(strand, HUE, [], SPAN)
    const chip = drawn.match(/<rect class="chip" x="([\d.]+)" y="[\d.]+" width="([\d.]+)"/)
    const [, x, length] = chip ?? drawn.match(/class="muted status" x="([\d.]+)"[^>]*textLength="([\d.]+)" lengthAdjust="spacing"/) ?? []
    const bar = drawn.match(/<rect class="(?:c|off) bar" x="([\d.]+)"/)?.[1]
    const [, badgeX, badgeW] = drawn.match(/<rect class="(?:dash|ct)" x="([\d.]+)" y="[\d.]+" width="([\d.]+)"/) ?? []

    return [
      Math.round((Number(bar) - Number(x) - Number(length)) * 10),
      Math.round((Number(x) - Number(badgeX) - Number(badgeW)) * 10),
    ]
  })

  expect(gaps.map(([after]) => after)).toEqual([96, 96, 96])
  expect(gaps.map(([, before]) => before)).toEqual([101, 101, 96])
})

test("a card shows when its strand last moved under its lane's right end, whatever its badges, open or not, none if it never moved", () => {
  const events = [
    { at: T + 72 * MIN, by: 'agent' as const, text: '' },
    { at: T, by: 'person' as const, text: '' },
  ]
  const moved = (drawn: string) => drawn.match(/<text class="muted mono moved" x="([\d.]+)" y="([\d.]+)"[^>]*text-anchor="end">([^<]*)</)
  const strands = [
    STRAND,
    { ...STRAND, handle: 'a long handle here' },
    { ...STRAND, isWaiting: false, isPinned: true, pull: 3, handle: 'a long handle here' },
    { ...STRAND, isDone: true },
  ]

  for (const strand of strands) {
    for (const isOpen of [false, true]) {
      const drawn = card(strand, HUE, events, SPAN, isOpen)
      const [, x, y, time] = moved(drawn) ?? []
      const [, laneX, laneY, laneW, laneH] = drawn.match(/<rect class="soft" x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/) ?? []

      expect(time).toBe('10:12')
      expect(Number(x)).toBe(Number(laneX) + Number(laneW))
      expect(Number(y)).toBeGreaterThan(Number(laneY) + Number(laneH))
      expect(Number(y)).toBeLessThan(HEAD_H)
    }
  }

  expect(moved(card(STRAND, HUE, [], SPAN))).toBeNull()
})

test('an open card draws its note uncut unless the log says it, its log, and room for its controls', () => {
  const note = 'word '.repeat(60).trim()
  const long = 'x'.repeat(400)
  const events = [
    { at: T + 0 * MIN, by: 'agent', text: '' },
    { at: T + 50 * MIN, by: 'person', text: 'ship it' },
    { at: T + 100 * MIN, by: 'agent', text: long },
  ] as const
  const shut = card({ ...STRAND, note }, HUE, [...events], SPAN)
  const open = card({ ...STRAND, note }, HUE, [...events], SPAN, true)
  const height = Number(open.match(/viewBox="0 0 \d+ ([\d.]+)"/)?.[1])
  const noteLines = [...open.matchAll(/<text class="muted note"[^>]*>([^<]*)<\/text>/g)].map(m => m[1])
  const logLines = [...open.matchAll(/<text class="fg log"[^>]*>([^<]*)<\/text>/g)].map(m => m[1])

  expect(shut).not.toMatch(/class="line"/)
  expect(open).toMatch(/class="line"/)
  expect(open).toMatch(/<g clip-path="url\(#inner\)">/)
  expect(height).toBeGreaterThan(HEAD_H + CARD_GAP)
  expect(Math.round(Number(open.match(/<rect class="card"[^>]*height="([\d.]+)"/)?.[1]) * 100)).toBe(Math.round((height - CARD_GAP - 1) * 100))
  expect(noteLines.join(' ')).toBe(note)
  expect(logLines[0]).toBe('ship it')
  expect([...logLines.slice(1).join('')]).toHaveLength(90)
  expect(logLines.at(-1)?.endsWith('…')).toBe(true)
  expect([...open.matchAll(/>(ME|YOU)</g)].map(m => m[1])).toEqual(['YOU', 'ME'])
  expect(open).toMatch(new RegExp(`<line class="line" x1="1" y1="${HEAD_H}" x2="${WIDTH - 1}"[^>]*/><clipPath id="inner">`))
  expect(card(STRAND, HUE, [{ at: T + 0 * MIN, by: 'agent', text: '' }], SPAN, true)).toMatch(
    new RegExp(`viewBox="0 0 ${WIDTH} ${HEAD_H + CONTROLS_H + CARD_GAP}"`),
  )
  expect(card({ ...STRAND, note: 'Approved' }, HUE, [{ at: T + 0 * MIN, by: 'agent', text: 'Approved' }], SPAN, true)).not.toMatch(
    /class="muted note"/,
  )
})

test('an open card marks the times from before the last compaction as approximate', () => {
  const events = [
    { at: new Date(2026, 11, 6, 9, 5).getTime(), by: 'agent', text: 'before' },
    { at: new Date(2026, 11, 6, 9, 50).getTime(), by: 'agent', text: 'after' },
  ] as const
  const frame = { ...SPAN, from: events[0].at, to: events[1].at, summary: new Date(2026, 11, 6, 9, 30).getTime() }
  const times = [...card(STRAND, HUE, [...events], frame, true).matchAll(/class="muted mono time"[^>]*>([^<]*)</g)].map(m => m[1])

  expect(times).toEqual(['~09:05', '09:50'])
})

test('the log keeps its digits, labels and texts in left-aligned columns, 12 apart', () => {
  const events = [
    { at: new Date(2026, 11, 6, 9, 5).getTime(), by: 'agent', text: 'before' },
    { at: new Date(2026, 11, 6, 9, 50).getTime(), by: 'person', text: 'after' },
  ] as const
  const frame = { ...SPAN, from: events[0].at, to: events[1].at, summary: new Date(2026, 11, 6, 9, 30).getTime() }
  const drawn = card(STRAND, HUE, [...events], frame, true)
  const xs = (pattern: RegExp) => [...drawn.matchAll(pattern)].map(m => Number(m[1]))
  const [timeW, tildeW, youW, gap] = [39.56, 7.91, 27.01, 12]

  expect(xs(/class="muted mono time" x="([\d.]+)"/g)).toEqual([15 - tildeW, 15])
  expect(xs(/class="(?:c|muted) who" x="([\d.]+)"/g).map(x => Math.round((x - 15 - timeW) * 100))).toEqual([gap * 100, gap * 100])
  expect(xs(/class="fg log" x="([\d.]+)"/g).map(x => Math.round((x - 15 - timeW - gap - youW) * 100))).toEqual([gap * 100, gap * 100])
  expect(drawn).not.toMatch(/who"[^>]*text-anchor/)
})

test('a lane hatches only the stretch before a compaction, and the legend names the hatch', () => {
  const events = [{ at: T + 50 * MIN, by: 'agent', text: '' }] as const
  const hatched = card(STRAND, HUE, [...events], { ...SPAN, summary: T + 40 * MIN })
  const width = (name: string) => Number(hatched.match(new RegExp(`<rect class="${name}"[^>]*width="([\\d.]+)"`))?.[1])

  expect(hatched).toMatch(/<pattern id="hatch" width="7" height="7"[^>]*rotate\(45\)"><line class="hatch"[^>]*stroke-width="1" shape-rendering="crispEdges"\/>/)
  expect(width('summary')).toBeGreaterThan(0)
  expect(width('summary')).toBeLessThan(width('soft'))
  expect(card(STRAND, HUE, [...events], { ...SPAN, from: T + 50 * MIN, summary: T + 40 * MIN })).not.toMatch(/class="summary"/)
  expect(legend(true, WIDTH)).toMatch(/>reaches the agent only as a summary</)
  expect(legend(false, WIDTH)).toMatch(
    /<circle class="muted" cx="6" cy="10" r="6"\/><\/g><text[^>]*>yours<.*<circle class="muted-ring" cx="6" cy="10" r="5.25" stroke-width="1.5"\/><\/g><text[^>]*>the agent’s</,
  )
  expect(legend(false, WIDTH)).not.toMatch(/summary/)
  expect(legend(false, WIDTH)).toMatch(/>yours<.*>the agent’s</)
})

test('the header is one semibold line, and every picture is drawn at the width it is given', () => {
  const drawn = header('2 open', WIDTH)
  const lane = (width: number) =>
    Number(card(STRAND, HUE, [], { ...SPAN, width }).match(/<rect class="soft"[^>]*width="([\d.]+)"/)?.[1])

  expect([...drawn.matchAll(/<text /g)]).toHaveLength(1)
  expect(header('2 open', WIDTH, T)).toMatch(new RegExp(`<text class="muted updated" x="${WIDTH}" [^>]*text-anchor="end">updated 09:00<`))
  expect(drawn).toMatch(/font-size="20.8" font-weight="600">2 open</)
  expect(drawn).toMatch(new RegExp(`viewBox="0 0 ${WIDTH} `))
  expect(legend(false, 600)).toMatch(/viewBox="0 0 600 /)
  expect(axis(0, 1, 600)).toMatch(/viewBox="0 0 600 /)
  expect(lane(WIDTH) - lane(600)).toBe(WIDTH - 600)
  expect(card(STRAND, HUE, [], { ...SPAN, width: 600 })).toMatch(/class="c dot" cx="21" cy="23.4" r="6"/)
})

test('events whose marks would touch draw as one mark with their count, and no two marks overlap', () => {
  const at = (minutes: number, by: 'agent' | 'person' = 'agent') => ({ at: T + minutes * MIN, by, text: '' })
  const drawn = card(
    STRAND, HUE,
    [at(60), at(61), at(62), at(63), at(64), at(65, 'person'), at(300), at(301), at(302), at(303), at(600)],
    { ...SPAN, to: T + 720 * MIN },
  )
  const marks = [...drawn.matchAll(/<circle class="((?:c ring|hollow) (?:agent|person|group))" cx="([\d.]+)" cy="[\d.]+" r="([\d.]+)" stroke-width="([\d.]+)"/g)]
    .map(m => ({
      kind: m[1],
      x: Number(m[2]),
      reach: Number(m[3]) + Number(m[4]) / 2,
      // A filled mark's stroke is a halo in the card's colour, so its dot ends inside it.
      size: m[1]?.startsWith('c ring') ? Number(m[3]) - Number(m[4]) / 2 : Number(m[3]) + Number(m[4]) / 2,
    }))
    .sort((a, b) => a.x - b.x)
  const counts = [...drawn.matchAll(/<text class="(on-chip|c) count"[^>]*>(\d+)</g)].map(m => [m[1], m[2]])

  expect(marks.map(mark => mark.kind)).toEqual(['c ring group', 'hollow group', 'hollow agent'])
  expect(new Set(marks.map(mark => mark.size))).toEqual(new Set([7]))
  expect(drawn.match(/font-size="([\d.]+)"[^>]*>6</)?.[1]).toBe('8')

  const crowd = card(STRAND, HUE, Array.from({ length: 120 }, (_, i) => at(60 + i / 100)), { ...SPAN, to: T + 720 * MIN })

  expect(crowd).toMatch(/font-size="6.5"[^>]*>99\+</)
  expect(counts).toEqual([['on-chip', '6'], ['c', '4']])
  expect(marks.slice(1).every((mark, i) => mark.x - (marks[i]?.x ?? 0) >= mark.reach + (marks[i]?.reach ?? 0))).toBe(true)
})

test('the axis centres a label on each round time over the lane, none outside it', () => {
  const at = (hours: number, minutes: number) => new Date(2026, 11, 6, hours, minutes).getTime()

  expect(ticksOf(at(8, 30), at(22, 36), WIDTH).map(clockOf)).toEqual(['08:00', '10:00', '12:00', '14:00', '16:00', '18:00', '20:00', '22:00'])
  expect(ticksOf(at(9, 7), at(12, 40), WIDTH).map(clockOf)).toEqual(['09:00', '09:30', '10:00', '10:30', '11:00', '11:30', '12:00', '12:30'])
  expect(ticksOf(at(9, 0), at(9, 3), WIDTH).map(clockOf)).toEqual(['09:00', '09:01', '09:02', '09:03'])
  expect(ticksOf(at(9, 0), at(9, 0) + 30_000, WIDTH)).toEqual([at(9, 0) + 30_000])
  const labels = [...axis(at(9, 7), at(12, 40), WIDTH).matchAll(/<text class="muted" x="([\d.]+)"[^>]*?( text-anchor="middle")?>([^<]*)</g)]

  expect(labels.map(m => m[3])).toEqual(['09:30', '10:00', '10:30', '11:00', '11:30', '12:00', '12:30'])
  expect(labels.every(m => m[2] !== undefined && Number(m[1]) >= 271)).toBe(true)
  expect([...axis(at(9, 59) + 50_000, at(10, 1), WIDTH).matchAll(/>(\d\d:\d\d)</g)].map(m => m[1])).toEqual(['10:00', '10:01'])
  expect(axis(0, 1, WIDTH)).toMatch(new RegExp(`viewBox="0 0 ${WIDTH} 19"`))
})

test('axis labels never touch: a short span in a narrow lane steps out until each has clear room', () => {
  const at = (hours: number, minutes: number) => new Date(2026, 11, 6, hours, minutes).getTime()
  const boxes = (from: number, to: number, width: number) =>
    [...axis(from, to, width).matchAll(/<text class="muted" x="([\d.]+)"[^>]*>(\d\d[:-]\d\d)</g)].map(m => Number(m[1]))

  for (const width of [520, 600, 944, 1400]) {
    for (const [from, to] of [[at(16, 15), at(16, 55)], [at(9, 0), at(9, 3)], [at(8, 30), at(22, 36)], [at(0, 0), at(0, 0) + 3 * 86_400_000]]) {
      const xs = boxes(from ?? 0, to ?? 0, width)

      expect(xs.length).toBeGreaterThan(0)
      expect(xs.slice(1).every((x, i) => x - (xs[i] ?? 0) >= 33 + 12)).toBe(true)
    }
  }

  expect([...axis(at(16, 15), at(16, 55), 520).matchAll(/>(\d\d:\d\d)</g)].map(m => m[1])).toEqual(['16:20', '16:30', '16:40', '16:50'])
})

test('wrap breaks on words, splits a word longer than a line, and caps the lines', () => {
  expect(wrap('one two three', 7)).toEqual(['one two', 'three'])
  expect(wrap('abcdefghij', 4)).toEqual(['abcd', 'efgh', 'ij'])
  expect(wrap('a\nb', 10)).toEqual(['a', 'b'])
  expect(wrap('aa bb cc dd', 2, 2)).toEqual(['aa', 'b…'])
  expect(wrap('', 10)).toEqual([])
})

test('hues come from a fixed list in turn, and start over past its end', () => {
  const hues = Array.from({ length: 12 }, (_, at) => hueAt(at))

  expect(hues).toEqual([28, 45, 210, 350, 180, 265, 305, 95, 150, 330, 28, 45])
  expect(hues.some(hue => hue > 100 && hue < 140)).toBe(false)
})

test('a strand keeps its hue, by the order it was declared in, when the order flips', async ($, on) => {
  mock.clock(on)
  await $.tool.call({
    tool: TOOL,
    strands: [
      { id: 'a', title: 'Alpha', pull: 0 },
      { id: 'b', title: 'Beta', pull: 3 },
    ],
  })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const hues = async () =>
    (await ui.findAll({ type: 'Svg' }))
      .slice(3)
      .map(one => [String(one.props.alt).split(',')[0], String(one.props.source).match(/\.c\{fill:hsl\((\d+),/)?.[1]])

  expect(await hues()).toEqual([['Beta', String(hueAt(1))], ['Alpha', String(hueAt(0))]])
  await ui.select({ key: 'order', value: 'started' })
  expect(await hues()).toEqual([['Alpha', String(hueAt(0))], ['Beta', String(hueAt(1))]])
  await ui.unmount()
})

test('the tool asks for short titles and notes', async ($, on) => {
  const told: string[] = []
  on('command.register', () => ({ value: { command: 'strands' } }))
  on('tool.register', (_, e) => {
    told.push(e.description)

    return { value: { tool: toolOf(e.name) } }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  expect(told[0]).toMatch(/`title`: a noun phrase of two to four words/)
  expect(told[0]).toMatch(/`note`: one short line, under 60 characters/)
  expect(told[0]).toMatch(/`waits` is true only when the person can act on it the moment they open the pane/)
  expect(told[0]).toMatch(/stuck without it, as when they have your options to pick from; a mere offer is not/)
  expect(told[0]).toMatch(/Judge every flag again with each update, and let the note name the act/)
  expect(told[0]).toMatch(/A task list or todo list shown under the message is not a strand/)
  expect(told[0]).toMatch(/else alone, before you answer; no call when no strand changes/)
  expect(told[0]).toMatch(/a question the task stops on sets `waits`, what the person called finished is `done`/)
  expect(told[0]?.length).toBeLessThan(4096)
})

test('another plugin that holds /strands costs the command, not the tool', async ($, on) => {
  const names: string[] = []
  on('command.register', () => ({ deny: '"/strands" is taken' }))
  on('tool.register', (_, e) => {
    names.push(toolOf(e.name))

    return { value: { tool: toolOf(e.name) } }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  expect(names).toEqual([TOOL])
})

test('a call with no strands is refused', async ($, on) => {
  mock.clock(on)
  const answer = await $.tool.call({ tool: TOOL, strands: 'none' })

  expect(answer.deny).toMatch(/Give `strands`/)
})

test('the open pane is retitled with the waits count, an unopened one never opened', async ($, on) => {
  mock.clock(on)
  const titles: (string | undefined)[] = []
  on('ui.open', (_, e) => {
    titles.push(e.title)

    return { value: { isPlaced: true } }
  })
  const waits = (on: boolean) => $.tool.call({ tool: TOOL, strands: [{ id: 'release', title: 'Release', waits: on }] })

  await waits(true)
  expect(titles).toEqual([])

  await $.command.run({ command: 'strands', args: '' })
  await waits(true)
  await $.tool.call({ tool: TOOL, strands: [{ id: 'invoice', title: 'Invoice', waits: true }] })
  await waits(false)
  await $.tool.call({ tool: TOOL, strands: [{ id: 'invoice', done: true }] })

  expect(titles).toEqual(['Strands · 1 wait', 'Strands · 2 waits', 'Strands · 1 wait', 'Strands'])
})

test('the closed line shows or hides the closed strands, newest closed first and dimmed, on every surface', async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  await $.tool.call({
    tool: TOOL,
    strands: [
      { id: 'a', title: 'Alpha', pull: 2 },
      { id: 'b', title: 'Beta', waits: true },
      { id: 'c', title: 'Gamma' },
    ],
  })
  await clock.advance(60_000)
  await $.tool.call({ tool: TOOL, strands: [{ id: 'a', done: true }] })
  await clock.advance(60_000)
  await $.tool.call({ tool: TOOL, strands: [{ id: 'b', done: true }] })

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })
    const titles = async () =>
      surface === 'terminal'
        ? (await ui.findAll({ type: 'Text' })).map(one => one.text).filter(text => /^(Alpha|Beta|Gamma)$/.test(text))
        : (await ui.findAll({ type: 'Svg' })).map(one => String(one.props.alt).split(',')[0]).filter(text => /^(Alpha|Beta|Gamma)$/.test(text))

    expect((await ui.find({ type: 'Text', text: /closed/ }))?.text).toBe('2 closed')
    expect(await titles()).toEqual(['Gamma'])

    await ui.press({ key: 'history' })
    expect(await titles()).toEqual(['Gamma', 'Beta', 'Alpha'])
    expect(await ui.find({ type: 'Text', text: 'waits on you' })).toBeUndefined()

    if (surface !== 'terminal') {
      const beta = (await ui.findAll({ type: 'Svg' })).map(one => String(one.props.source)).find(one => one.includes('closed</text>'))
      expect(beta).toMatch(/\.c\{fill:hsl\(\d+,12%/)
    }

    await ui.press({ key: 'open:b' })
    expect(await ui.find({ key: 'reopen:b' })).toBeDefined()
    expect(await ui.find({ key: 'resolve:b' })).toBeUndefined()
    expect(await ui.find({ key: 'pin:b' })).toBeUndefined()
    await ui.press({ key: 'open:b' })

    await ui.press({ key: 'history' })
    expect(await titles()).toEqual(['Gamma'])
    await ui.unmount()
  }
})

test('Reopen puts a strand back as it was, the next prompt tells the agent, and the agent can close it again', async ($, on) => {
  mock.clock(on)
  const told: string[] = []
  on('prompt.submit', (_, e) => {
    told.push(...(e.context ?? []).filter(one => one.startsWith('The person')))

    return { text: e.text }
  })
  const titles: (string | undefined)[] = []
  on('ui.open', (_, e) => {
    titles.push(e.title)

    return { value: { isPlaced: true } }
  })
  await $.tool.call({ tool: TOOL, strands: [{ id: 'release', title: 'Release', waits: true, pull: 2 }] })
  await $.tool.call({ tool: TOOL, strands: [{ id: 'release', done: true }] })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'history' })
  await ui.press({ key: 'open:release' })
  await ui.press({ key: 'reopen:release' })

  expect(await drawnIn(ui, /<text class="(?:muted|on-chip) status"[^>]*>([^<]*)<\/text>/g)).toEqual(['waits on you'])
  expect(await ui.find({ key: 'resolve:release' })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /closed/ })).toBeUndefined()
  expect(titles).toEqual(['Strands · 1 wait'])
  await ui.unmount()

  await $.prompt.submit({ text: 'typed' })
  expect(told).toEqual(['The person reopened these strands in the Strands pane: Release.'])

  const answer = await $.tool.call({ tool: TOOL, strands: [{ id: 'release', done: true }] })
  expect(answer.result).toBe('0 open, 1 closed.')
})

test('Reopen sends what the reply box holds first, and a reopen and close the agent never heard of cancel out', async ($, on) => {
  mock.clock(on)
  const sent: { text: string; context: string[] }[] = []
  on('prompt.submit', (_, e) => {
    sent.push({ text: e.text, context: [...(e.context ?? [])] })

    return { text: e.text }
  })
  await $.tool.call({ tool: TOOL, strands: [{ id: 'release', title: 'Release' }] })
  await $.tool.call({ tool: TOOL, strands: [{ id: 'release', done: true }] })

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'history' })
  await ui.press({ key: 'open:release' })
  await ui.input({ key: 'reply:release', text: 'one more thing', kind: 'change' })
  await ui.press({ key: 'reopen:release' })
  await ui.press({ key: 'resolve:release' })
  await ui.press({ key: 'history' })
  await ui.unmount()

  await $.prompt.submit({ text: 'typed' })

  expect(sent.map(one => one.text)).toEqual(['[Release] one more thing', 'typed'])
  expect(sent[1]?.context).toEqual([])
})

test('a closed card shows collapsed in the section, however it was open before it closed', async ($, on) => {
  mock.clock(on)
  await $.tool.call({
    tool: TOOL,
    strands: [
      { id: 'a', title: 'Alpha' },
      { id: 'b', title: 'Beta' },
      { id: 'c', title: 'Gamma' },
    ],
  })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'open:a' })
  await ui.press({ key: 'open:b' })
  await $.tool.call({ tool: TOOL, strands: [{ id: 'a', done: true }] })
  await ui.press({ key: 'resolve:b' })
  await ui.press({ key: 'history' })

  expect(await ui.find({ key: 'open:a' })).toBeDefined()
  expect(await ui.find({ key: 'reopen:a' })).toBeUndefined()
  expect(await ui.find({ key: 'reopen:b' })).toBeUndefined()

  await ui.press({ key: 'open:a' })
  await $.tool.call({ tool: TOOL, strands: [{ id: 'c', note: 'moved' }] })
  expect(await ui.find({ key: 'reopen:a' })).toBeDefined()

  await ui.press({ key: 'history' })
  await ui.press({ key: 'history' })
  expect(await ui.find({ key: 'reopen:a' })).toBeUndefined()
  await ui.press({ key: 'history' })
  await ui.unmount()
})

test('the new-thought field ends the pane with room under it for its focus ring', async ($, on) => {
  mock.clock(on)
  await $.tool.call({ tool: TOOL, strands: [{ id: 'release', title: 'Release' }] })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const boxes = await ui.findAll({ type: 'Box' })

  expect(boxes.at(-1)?.props.paddingBottom).toBe('sm')
  expect((await ui.findAll({ type: 'Input' })).at(-1)?.props.placeholder).toBe('A new thought, in no strand')
  await ui.unmount()
})

const answered = (answer: string, reason: 'answer' | 'aborted' = 'answer') =>
  ({ answer, durationMs: 1, isAborted: reason === 'aborted', turnId: 'turn', reason }) as const

const turns = (on: Parameters<Parameters<typeof test>[1]>[1]) => {
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
}

// A prompt typed in the chat, and the turn it starts.
const typed = async ($: Parameters<Parameters<typeof test>[1]>[0], text: string) => {
  await $.prompt.submit({ text })
  await $.turn.start({ text, turnId: 'turn' })
}

const alphaIn = async ($: Parameters<Parameters<typeof test>[1]>[0]) => {
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'open:a' })
  const log = await drawnIn(ui, /<text class="fg log"[^>]*>([^<]*)<\/text>/g)
  const who = await whoIn(ui)
  const alt = (await ui.findAll({ type: 'Svg' })).map(one => String(one.props.alt)).find(one => one.startsWith('Alpha'))
  await ui.unmount()

  return { log, who, alt }
}

test('an answer to a strand reply that never called the tool is logged in the strand as the agent, and becomes its note', async ($, on) => {
  mock.clock(on)
  on('prompt.submit', (_, e) => ({ text: e.text }))
  turns(on)
  await $.tool.call({ tool: TOOL, strands: [{ id: 'a', title: 'Alpha', note: 'set up' }] })
  await typed($, '[Alpha] which branch?')
  await $.turn.complete(answered('\n**The `dev` branch**, since 0.2.0.\nMore below.'))

  const { log, who, alt } = await alphaIn($)

  expect(log).toEqual(['set up', 'which branch?', 'The dev branch, since 0.2.0.'])
  expect(who).toEqual(['muted ME', 'c YOU', 'muted ME'])
  expect(alt).toContain('1 by you, The dev branch, since 0.2.0.,')
})

test('an answer to a reply sent from the pane is logged too, and only its own, though another turn was running', async ($, on) => {
  mock.clock(on)
  const sent: string[] = []
  on('prompt.submit', (_, e) => {
    sent.push(e.text)

    return { text: e.text }
  })
  turns(on)
  await $.tool.call({ tool: TOOL, strands: [{ id: 'a', title: 'Alpha', note: 'set up' }] })
  await typed($, 'what time is it?')
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'open:a' })
  await ui.input({ key: 'reply:a', text: 'which branch?' })
  await ui.press({ key: 'open:a' })
  await ui.unmount()
  await $.turn.complete(answered('Noon.'))
  await $.turn.start({ text: sent[1] ?? '', turnId: 'turn' })
  await $.turn.complete(answered('The dev branch.'))

  expect((await alphaIn($)).log).toEqual(['set up', 'which branch?', 'The dev branch.'])
})

test('a strand reply whose turn moved the strand with the tool adds nothing more', async ($, on) => {
  mock.clock(on)
  on('prompt.submit', (_, e) => ({ text: e.text }))
  turns(on)
  await $.tool.call({ tool: TOOL, strands: [{ id: 'a', title: 'Alpha', note: 'set up' }] })
  await typed($, '[Alpha] which branch?')
  await $.tool.call({ tool: TOOL, strands: [{ id: 'a', note: 'dev, from now on' }] })
  await $.turn.complete(answered('The dev branch.'))

  expect((await alphaIn($)).log).toEqual(['set up', 'which branch?', 'dev, from now on'])
})

test('a prompt outside any strand, or an interrupted strand turn, logs nothing, and nothing carries to the next turn', async ($, on) => {
  mock.clock(on)
  on('prompt.submit', (_, e) => ({ text: e.text }))
  turns(on)
  await $.tool.call({ tool: TOOL, strands: [{ id: 'a', title: 'Alpha', note: 'set up' }] })
  await typed($, 'what time is it?')
  await $.turn.complete(answered('Noon.'))
  await typed($, '[Alpha] which branch?')
  await $.turn.complete(answered('The dev', 'aborted'))
  await typed($, 'and now?')
  await $.turn.complete(answered('Still noon.'))

  expect((await alphaIn($)).log).toEqual(['set up', 'which branch?'])
})

test('a prompt names the pulling open strands that have not moved for 2 hours, each again only 2 hours after, never one at pull 0', async ($, on) => {
  const clock = mock.clock(on, { now: new Date(2026, 11, 8, 8, 0).getTime() })
  const told: string[][] = []
  on('prompt.submit', (_, e) => {
    told.push((e.context ?? []).flatMap(one => one.split('\n')).filter(one => one.startsWith('These strands')))

    return { text: e.text }
  })
  const line = (names: string) =>
    `These strands have not moved for 2 hours: ${names}. Update or close each with ${TOOL} in this turn.`

  await $.tool.call({
    tool: TOOL,
    strands: [
      { id: 'a', title: 'Alpha', note: 'set up', pull: 1 },
      { id: 'c', title: 'Gone', note: 'set up', pull: 1 },
      { id: 'i', title: 'Idle', note: 'set up', pull: 0 },
    ],
  })
  await $.tool.call({ tool: TOOL, strands: [{ id: 'c', done: true }] })
  await clock.advance(60 * 60 * 1000)
  await $.tool.call({ tool: TOOL, strands: [{ id: 'b', title: 'Beta', note: 'set up', pull: 1 }] })

  for (let hour = 0; hour < 4; hour += 1) {
    await $.prompt.submit({ text: 'hello' })
    await clock.advance(30 * 60 * 1000)
    await $.prompt.submit({ text: 'hello again' })
    await clock.advance(30 * 60 * 1000)
  }

  expect(told).toEqual([
    [],
    [],
    [line('"Alpha" since 08:00')],
    [],
    [line('"Beta" since 09:00')],
    [],
    [line('"Alpha" since 08:00')],
    [],
  ])
})

test('a turn of untracked edits or subagents is named on the next prompt, once; a turn that moved a strand, only read or ran commands, or made one edit is not', async ($, on) => {
  mock.clock(on)
  const told: string[][] = []
  on('prompt.submit', (_, e) => {
    told.push((e.context ?? []).filter(one => one.startsWith('Your last turn')))

    return { text: e.text }
  })
  for (const tool of ['Bash', 'Read', 'Edit', 'Write', 'NotebookEdit', 'Agent']) on('tool.call', { tool }, () => ({ result: 'ok' }))
  turns(on)
  const run = async (...tools: string[]) => {
    for (const tool of tools) await $.tool.call({ tool } as Parameters<typeof $.tool.call>[0])
  }
  const line = (calls: number) =>
    `Your last turn made ${calls} edits or subagent launches and moved no strand. Open or update a strand for that work with ${TOOL} in this turn.`

  await $.prompt.submit({ text: 'untracked' })
  await run('Read', 'Edit', 'Write', 'NotebookEdit', 'Agent')
  await $.turn.complete(answered('Done.'))
  await $.prompt.submit({ text: 'tracked' })
  await run('Edit', 'Edit')
  await $.tool.call({ tool: TOOL, strands: [{ id: 'a', title: 'Alpha', note: 'set up' }] })
  await run('Edit', 'Agent')
  await $.turn.complete(answered('Done.'))
  await $.prompt.submit({ text: 'reading' })
  await run('Read', 'Bash', 'Bash', 'Read', 'Bash')
  await $.turn.complete(answered('Done.'))
  await $.prompt.submit({ text: 'one edit' })
  await run('Read', 'Edit')
  await $.turn.complete(answered('Done.'))
  await $.prompt.submit({ text: 'untracked again' })
  await run('Edit', 'Edit')
  await $.turn.complete(answered('Done.'))
  await $.prompt.submit({ text: 'told' })
  await $.turn.complete(answered('Done.'))
  await $.prompt.submit({ text: 'quiet' })

  expect(told).toEqual([[], [line(4)], [], [], [], [line(2)], []])
})

test('a call to the strands tool before the next prompt settles the reminder it owed', async ($, on) => {
  mock.clock(on)
  const told: string[][] = []
  on('prompt.submit', (_, e) => {
    told.push((e.context ?? []).filter(one => one.startsWith('Your last turn')))

    return { text: e.text }
  })
  on('tool.call', { tool: 'Edit' }, () => ({ result: 'ok' }))
  turns(on)

  await $.prompt.submit({ text: 'untracked' })
  for (let call = 0; call < 2; call += 1) await $.tool.call({ tool: 'Edit', file_path: 'a.md', old_string: 'a', new_string: 'b' })
  await $.turn.complete(answered('Done.'))
  await $.tool.call({ tool: TOOL, strands: [{ id: 'a', title: 'Alpha', note: 'set up' }] })
  await $.prompt.submit({ text: 'next' })

  expect(told).toEqual([[], []])
})

test('each prompt gives the agent the open strands by pull, each with its id, and only when the list changed', async ($, on) => {
  const clock = mock.clock(on, { now: new Date(2026, 11, 8, 8, 0).getTime() })
  const told: string[][] = []
  on('prompt.submit', (_, e) => {
    told.push([...(e.context ?? [])])

    return { text: e.text }
  })

  await $.tool.call({
    tool: TOOL,
    strands: [
      { id: 'a', title: 'Alpha', note: 'set up' },
      { id: 'b', title: 'PR 218', handle: '#218', note: 'Approved; yours to merge', waits: true, pull: 2 },
      { id: 'c', title: 'Gone', note: 'set up' },
    ],
  })
  await $.tool.call({ tool: TOOL, strands: [{ id: 'c', done: true }] })
  await $.prompt.submit({ text: 'one' })
  await $.prompt.submit({ text: 'two' })
  await clock.advance(5 * 60 * 1000)
  await $.tool.call({ tool: TOOL, strands: [{ id: 'a', pull: 1 }] })
  await $.prompt.submit({ text: 'three' })
  await $.tool.call({ tool: TOOL, strands: [{ id: 'a', done: true }, { id: 'b', done: true }] })
  await $.prompt.submit({ text: 'four' })
  await $.prompt.submit({ text: 'five' })

  const pr = 'b: "PR 218" (#218) · waits on the person · pull 2 · Approved; yours to merge · moved 08:00'

  expect(told).toEqual([
    [`Open strands, by pull:\n${pr}\na: "Alpha" · pull 0 · set up · moved 08:00`],
    [],
    [`Open strands, by pull:\n${pr}\na: "Alpha" · pull 1 · set up · moved 08:05`],
    ['No strands are open.'],
    [],
  ])
})

test('a strand reply typed in the chat is logged as the person once, as a reply from the pane is', async ($, on) => {
  mock.clock(on)
  on('prompt.submit', (_, e) => ({ text: e.text }))
  await $.tool.call({ tool: TOOL, strands: [{ id: 'a', title: 'Alpha', note: 'set up' }] })
  await $.prompt.submit({ text: '[Alpha] typed here' })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'open:a' })
  await ui.input({ key: 'reply:a', text: 'sent from the pane' })
  await ui.press({ key: 'open:a' })
  await ui.unmount()
  await $.prompt.submit({ text: 'something else' })

  const { log, who } = await alphaIn($)

  expect(log).toEqual(['set up', 'typed here', 'sent from the pane'])
  expect(who).toEqual(['muted ME', 'c YOU', 'c YOU'])
})
