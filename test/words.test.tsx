import { expect, mock, test } from 'claude-code/testing'

import { PANE, TOOL, toolOf } from './kit'

type On = Parameters<Parameters<typeof test>[1]>[1]

const MIN = 60_000
const T = new Date(2026, 11, 8, 9, 0).getTime()

// What reaches the conversation, and what the agent is told with it; the first `refusals` prompts are refused.
const hear = (on: On, refusals = 0) => {
  const heard: { sent: string[]; told: string[] } = { sent: [], told: [] }
  const left = { refusals }
  on('prompt.submit', (_, e) => {
    if (left.refusals > 0) {
      left.refusals -= 1

      return { text: e.text, drop: 'refused' }
    }

    heard.sent.push(e.text)
    heard.told.push((e.context ?? []).join('\n'))

    return { text: e.text }
  })

  return heard
}

type Drawn = { findAll: (query: { type: string }) => Promise<{ key?: string; text: string; props: Record<string, unknown> }[]> }

const valuesIn = async (ui: Drawn) => (await ui.findAll({ type: 'Input' })).map(one => one.props.value).filter(Boolean)

test('a second Enter sends nothing more, in a strand or in none', async ($, on) => {
  mock.clock(on, { now: T })
  const { sent } = hear(on)
  await $.tool.call({ tool: TOOL, strands: [{ id: 'a', title: 'Alpha' }] })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'open:a' })
  const [reply, thought] = [{ key: 'reply:a', text: 'ship it' }, { key: 'new', text: 'and this' }]
  await Promise.all([ui.input(reply), ui.input(reply)])
  await Promise.all([ui.input(thought), ui.input(thought)])
  await ui.unmount()

  expect(sent).toEqual(['[Alpha] ship it', 'and this'])
})

test('Enter and Resolve in one moment send the reply once', async ($, on) => {
  mock.clock(on, { now: T })
  const { sent } = hear(on)
  await $.tool.call({ tool: TOOL, strands: [{ id: 'a', title: 'Alpha' }] })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'open:a' })
  await ui.input({ key: 'reply:a', text: 'ship it', kind: 'change' })
  await Promise.all([ui.press({ key: 'resolve:a' }), ui.input({ key: 'reply:a', text: 'ship it' })])
  await ui.unmount()

  expect(sent).toEqual(['[Alpha] ship it'])
})

test('words the conversation refused are back in their box, and go out when sent again', async ($, on) => {
  mock.clock(on, { now: T })
  const { sent } = hear(on, 2)
  await $.tool.call({ tool: TOOL, strands: [{ id: 'a', title: 'Alpha' }] })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'open:a' })
  await ui.input({ key: 'reply:a', text: 'ship it' })
  expect(await valuesIn(ui)).toEqual(['ship it'])
  await ui.input({ key: 'new', text: 'and this' })
  expect(await valuesIn(ui)).toEqual(['ship it', 'and this'])

  await ui.input({ key: 'reply:a:2', text: 'ship it' })
  await ui.unmount()
  expect(sent).toEqual(['[Alpha] ship it'])
})

test('words given back stay in their box, edited or not, and the log does not say they were sent', async ($, on) => {
  mock.clock(on, { now: T })
  hear(on, 1)
  const redraw = (note: string) => $.tool.call({ tool: TOOL, strands: [{ id: 'b', title: 'Beta', note }] })
  await $.tool.call({ tool: TOOL, strands: [{ id: 'a', title: 'Alpha', note: 'set up' }] })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'open:a' })
  await ui.input({ key: 'reply:a', text: 'ship it' })
  await redraw('one')
  await redraw('two')
  expect(await valuesIn(ui)).toEqual(['ship it'])
  expect(await ui.find({ type: 'Text', text: 'ship it' })).toBeUndefined()

  await ui.input({ key: 'reply:a:2', text: 'ship it now', kind: 'change' })
  await redraw('three')
  expect(await valuesIn(ui)).toEqual(['ship it now'])
  await ui.unmount()
})

test('a reply refused as its strand resolves shows in the closed strand', async ($, on) => {
  mock.clock(on, { now: T })
  hear(on, 1)
  await $.tool.call({ tool: TOOL, strands: [{ id: 'a', title: 'Alpha' }] })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'open:a' })
  await ui.input({ key: 'reply:a', text: 'ship it', kind: 'change' })
  await ui.press({ key: 'resolve:a' })

  expect(await ui.find({ key: 'reopen:a' })).toBeDefined()
  expect(await valuesIn(ui)).toEqual(['ship it'])
  await ui.unmount()
})

test('Resolve sends the reply in the box though the pane cannot take its new title', async ($, on) => {
  mock.clock(on, { now: T })
  const { sent } = hear(on)
  on('ui.open', () => {
    throw new Error('no pane')
  })
  await $.tool.call({ tool: TOOL, strands: [{ id: 'a', title: 'Alpha', waits: true }] })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'open:a' })
  await ui.input({ key: 'reply:a', text: 'ship it', kind: 'change' })
  await ui.press({ key: 'resolve:a' }).catch(() => undefined)
  await ui.unmount()

  expect(sent).toEqual(['[Alpha] ship it'])
})

test('a pane opened again shows the words left in its boxes', async ($, on) => {
  mock.clock(on, { now: T })
  on('ui.open', () => ({ value: { isPlaced: true } }))
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.input({ key: 'new', text: 'half a thou', kind: 'change' })
  await ui.unmount()
  await $.command.run({ command: 'strands', args: '' })
  const again = await $.ui.mount({ ...PANE, surface: 'terminal' })

  expect(await valuesIn(again)).toEqual(['half a thou'])
  await again.unmount()
})

test('past midnight a time of the day before reads as its date, though nothing moved since', async ($, on) => {
  const clock = mock.clock(on, { now: T })
  const { told } = hear(on)
  on('command.register', () => ({ value: { command: 'strands' } }))
  on('tool.register', (_, e) => ({ value: { tool: toolOf(e.name) } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ source: 'startup', cwd: '/work' })
  await $.tool.call({ tool: TOOL, strands: [{ id: 'a', title: 'Alpha', note: 'set up', pull: 2 }] })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const times = async () => (await ui.findAll({ type: 'Text' })).map(one => one.text).filter(text => /\d\d[-:]\d\d$/.test(text))
  expect(await times()).toEqual(['updated 09:00', '09:00'])

  await clock.advance(26 * 60 * MIN)
  expect(await times()).toEqual(['updated 12-08', '12-08'])
  await ui.unmount()
  const picture = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const alts = (await picture.findAll({ type: 'Svg' })).map(one => String(one.props.alt))
  expect(alts).toContain('From 12-08 09:00 to 12-08 09:00')
  await picture.unmount()

  await $.prompt.submit({ text: 'morning' })
  expect(told[0]).toContain('set up · moved 12-08 09:00')
  expect(told[0]).toContain('"Alpha" since 12-08')
})

test('what the last conversation was told or owes ends with it', async ($, on) => {
  mock.clock(on, { now: T })
  const { told } = hear(on)
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  await $.tool.call({ tool: TOOL, strands: [{ id: 'a', title: 'Alpha', note: 'set up' }] })
  await $.prompt.submit({ text: '[Alpha] one?' })
  await $.session.end({ sessionId: 'one', reason: 'clear' })
  await $.prompt.submit({ text: 'fresh' })

  expect(told).toHaveLength(2)
  expect(told[1]).toContain('Open strands, by pull:\na: "Alpha"')
})

test('a strand with the id new keeps its words apart from the box at the bottom', async ($, on) => {
  mock.clock(on, { now: T })
  const { sent } = hear(on)
  await $.tool.call({ tool: TOOL, strands: [{ id: 'new', title: 'Alpha' }] })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'open:new' })
  await ui.input({ key: 'reply:new', text: 'for alpha', kind: 'change' })
  await ui.input({ key: 'new', text: 'a loose thou', kind: 'change' })
  await ui.redraw()
  expect(await valuesIn(ui)).toEqual(['for alpha', 'a loose thou'])

  await ui.input({ key: 'reply:new', text: 'for alpha' })
  expect(sent).toEqual(['[Alpha] for alpha'])
  expect(await valuesIn(ui)).toEqual(['a loose thou'])
  await ui.unmount()
})

test('a clear takes the words left for its strands, and keeps a thought in none', async ($, on) => {
  mock.clock(on, { now: T })
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  await $.tool.call({ tool: TOOL, strands: [{ id: 'a', title: 'Alpha' }] })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'open:a' })
  await ui.input({ key: 'reply:a', text: 'old words', kind: 'change' })
  await ui.input({ key: 'new', text: 'a loose thou', kind: 'change' })
  await $.session.end({ sessionId: 'one', reason: 'clear' })
  await $.tool.call({ tool: TOOL, strands: [{ id: 'a', title: 'Another' }] })

  expect(await valuesIn(ui)).toEqual(['a loose thou'])
  await ui.unmount()
})

test('a strand may be named after what every object has, and hold a character no picture can', async ($, on) => {
  mock.clock(on, { now: T })
  await $.tool.call({ tool: TOOL, strands: [{ id: 'constructor', title: 'Alpha', note: 'set\u0007 up\ud800\nand on\there' }, { id: 'b\u0007b' }] })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'open:constructor-' })
  const drawn = (await ui.findAll({ type: 'Svg' })).map(one => String(one.props.source)).join('')

  expect(drawn).toContain('set up')
  expect(drawn).not.toMatch(/[\u0007\p{Cs}]/u)
  await ui.unmount()
})
