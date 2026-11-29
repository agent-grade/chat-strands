import { expect, mock, test } from 'claude-code/testing'

import { lane, spark } from '../hooks/lane'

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

test('the agent opens strands and the pane lists them, on every surface', async ($, on) => {
  mock.clock(on)
  await $.tool.call({
    tool: TOOL,
    strands: [
      { id: 'invoice', title: 'Invoice', note: 'Sent, waiting for payment.' },
      { id: 'release', title: 'Release', note: 'Needs a go.', waits: true },
    ],
  })

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })

    expect(await ui.find({ type: 'Text', text: /^Invoice$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /waits on you/ })).toBeDefined()
    await ui.unmount()
  }
})

test('the cards draw at 40 columns on every surface', async ($, on) => {
  mock.clock(on)
  await $.tool.call({
    tool: TOOL,
    strands: [
      {
        id: 'release',
        title: 'A release title long enough to be cut at forty columns',
        note: 'Needs a go.',
        waits: true,
        pull: 3,
      },
      { id: 'invoice', title: 'Invoice', pull: 1 },
    ],
  })

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })

    expect(await ui.find({ type: 'Text', text: /^1 waits on you · 2 open$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^▂▄▆$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^▄▆$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /lifted by the agent/ })).toBeDefined()
    expect(await ui.find({ key: 'reply:release' })).toBeDefined()
    expect(await ui.find({ key: 'resolve:invoice' })).toBeDefined()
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

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })

    await ui.input({ key: 'reply:release', text: 'ship it' })
    await ui.input({ key: 'new', text: 'something else' })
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

  await ui.press({ key: 'resolve:invoice' })
  expect(await ui.find({ type: 'Text', text: /^Invoice$/ })).toBeUndefined()
  expect((await ui.find({ type: 'Text', text: /closed/ }))?.text).toBe('1 closed')

  await $.prompt.submit({ text: 'typed' })
  await $.prompt.submit({ text: 'typed again' })

  expect(told).toEqual([
    'The person closed these strands in the Strands pane: Invoice.',
  ])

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

  await ui.press({ key: 'pin:b' })
  expect(await ui.find({ type: 'Text', text: /lifted by you/ })).toBeDefined()
  expect(await ui.find({ key: 'pin:b' })).toBeDefined()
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

  await ui.press({ key: 'pin:a' })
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

  await ui.press({ key: 'pin:b' })
  await ui.unmount()

  const first = await $.tool.call({ tool: TOOL, strands: [{ id: 'a', note: 'moved' }] })
  const second = await $.tool.call({ tool: TOOL, strands: [{ id: 'a', note: 'again' }] })

  expect(first.result).toBe(
    '2 open, 0 closed. The person pinned these strands in the Strands pane: Beta. Pinned by the person: Beta.',
  )
  expect(second.result).toBe('2 open, 0 closed. Pinned by the person: Beta.')
})

test('a lane puts each event at its time, the person larger, the arrow only while open', () => {
  const touches = [
    { at: 0, by: 'agent' },
    { at: 50, by: 'person' },
    { at: 100, by: 'agent' },
  ] as const
  const open = lane([...touches], 0, 100, 200, '#123456', true)
  const shut = lane([...touches], 0, 100, 200, '#123456', false)
  const xs = [...open.matchAll(/class="(agent|person)" cx="([\d.]+)"/g)].map(m => [m[1], Number(m[2])])

  expect(xs).toEqual([
    ['agent', 7],
    ['person', 96],
    ['agent', 185],
  ])
  expect(open).toMatch(/viewBox="0 0 200 22"/)
  expect(open).toMatch(/class="arrow"/)
  expect(shut).not.toMatch(/class="arrow"/)
  expect(open).not.toMatch(/<text/)
  expect(lane([], 0, 100, 200, '#123456', true)).not.toMatch(/<circle/)
})

test('a sparkline marks the same events in cells', () => {
  expect(
    spark(
      [
        { at: 0, by: 'agent' },
        { at: 100, by: 'person' },
      ],
      0,
      100,
      5,
    ),
  ).toBe('•···●')
})

test('the lanes draw on every surface, a track where Svg is and a sparkline where not', async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })

  await $.tool.call({ tool: TOOL, strands: [{ id: 'release', title: 'Release' }] })
  await clock.advance(60_000)
  await $.tool.call({ tool: TOOL, strands: [{ id: 'release', title: 'Release' }] })
  await $.tool.call({ tool: TOOL, strands: [{ id: 'release', note: 'moved' }] })

  const first = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await first.press({ key: 'pin:release' })
  await first.unmount()

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...PANE, surface })

    if (surface === 'terminal') {
      expect(await ui.find({ type: 'Text', text: /^[•●·]+$/ })).toBeDefined()
    } else {
      const track = await ui.find({ type: 'Svg' })

      expect(track?.props.alt).toMatch(/^3 events, last \d\d:\d\d, 1 by you$/)
    }

    expect(await ui.find({ type: 'Text', text: /^\d\d:\d\d$/ })).toBeDefined()
    await ui.unmount()
  }
})

test('a call with no strands is refused', async ($, on) => {
  mock.clock(on)
  const answer = await $.tool.call({ tool: TOOL, strands: 'none' })

  expect(answer.deny).toMatch(/Give `strands`/)
})
