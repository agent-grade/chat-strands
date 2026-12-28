import { expect, mock, test } from 'claude-code/testing'

import { PANE, TOOL, toolOf } from './kit'

type Engine = Parameters<Parameters<typeof test>[1]>[0]
type On = Parameters<Parameters<typeof test>[1]>[1]

const ALPHA = { id: 'a', title: 'Alpha', note: 'set up' }
const BETA = { id: 'b', title: 'Beta', note: 'set up' }

// The conversation: every prompt but `no` enters, and the test says when a turn starts and how it ends.
const talk = async ($: Engine, on: On, ...strands: object[]) => {
  mock.clock(on)
  on('prompt.submit', (_, e) => ({ text: e.text, ...(e.text === 'no' ? { drop: 'refused' } : {}) }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  await $.tool.call({ tool: TOOL, strands: strands.length > 0 ? strands : [ALPHA, BETA] })
}

const start = ($: Engine, text: string) => $.turn.start({ text, turnId: 'turn' })

const end = ($: Engine, answer: string) =>
  $.turn.complete({ answer, durationMs: 1, isAborted: false, turnId: 'turn', reason: 'answer' })

const reply = async ($: Engine, id: string, text: string, isResolved = false) => {
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: `open:${id}` })
  const key = (await ui.findAll({ type: 'Input' })).map(one => one.key ?? '').find(one => one.startsWith(`reply:${id}`)) ?? ''
  await ui.input({ key, text, ...(isResolved ? { kind: 'change' as const } : {}) })
  if (isResolved) await ui.press({ key: `resolve:${id}` })
  else await ui.press({ key: `open:${id}` })
  await ui.unmount()
}

const logOf = async ($: Engine, id: string, isClosed = false) => {
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  if (isClosed) await ui.press({ key: 'history' })
  await ui.press({ key: `open:${id}` })
  const drawn = (await ui.findAll({ type: 'Svg' })).map(one => String(one.props.source)).join('')
  await ui.press({ key: `open:${id}` })
  if (isClosed) await ui.press({ key: 'history' })
  await ui.unmount()

  return [...drawn.matchAll(/<text class="fg log"[^>]*>([^<]*)<\/text>/g)].map(one => one[1])
}

test('an answer to several prompts at once goes to no strand, and the next one to its own again', async ($, on) => {
  await talk($, on)
  await $.prompt.submit({ text: 'what time is it?' })
  await start($, 'what time is it?')
  await reply($, 'a', 'one?')
  await reply($, 'b', 'two?')
  await end($, 'Noon.')
  await start($, '[Beta] two?')
  await end($, 'Both answered.')
  expect([await logOf($, 'a'), await logOf($, 'b')]).toEqual([['set up', 'one?'], ['set up', 'two?']])

  await reply($, 'a', 'three?')
  await start($, '[Alpha] three?')
  await end($, 'Three.')
  expect(await logOf($, 'a')).toEqual(['set up', 'one?', 'three?', 'Three.'])
})

test('a typed prompt that runs ahead of a reply queued from the pane leaves each its own answer', async ($, on) => {
  await talk($, on)
  await $.prompt.submit({ text: 'what time is it?' })
  await start($, 'what time is it?')
  await reply($, 'a', 'one?')
  await $.prompt.submit({ text: '[Beta] two?' })
  await end($, 'Noon.')
  await start($, '[Beta] two?')
  await end($, 'Two.')
  await start($, '[Alpha] one?')
  await end($, 'One.')

  expect([await logOf($, 'a'), await logOf($, 'b')]).toEqual([['set up', 'one?', 'One.'], ['set up', 'two?', 'Two.']])
})

test('a prompt a hook refused does not cost the next reply its answer, from the pane or typed', async ($, on) => {
  await talk($, on)
  await $.prompt.submit({ text: 'no' })
  await reply($, 'a', 'one?')
  await start($, '[Alpha] one?')
  await end($, 'One.')
  await $.prompt.submit({ text: 'no' })
  await $.prompt.submit({ text: '[Beta] two?' })
  await start($, '[Beta] two?')
  await end($, 'Two.')

  expect([await logOf($, 'a'), await logOf($, 'b')]).toEqual([['set up', 'one?', 'One.'], ['set up', 'two?', 'Two.']])
})

test('a slash command the model answers does not cost the next reply its answer', async ($, on) => {
  await talk($, on)
  await $.prompt.submit({ text: '/hello world', command: 'hello' })
  await start($, '<command-message>hello</command-message>')
  await end($, 'Hello.')
  await reply($, 'a', 'one?')
  await start($, '[Alpha] one?')
  await end($, 'One.')

  expect(await logOf($, 'a')).toEqual(['set up', 'one?', 'One.'])
})

test('a prompt that went into a running turn does not cost the next reply its answer', async ($, on) => {
  await talk($, on)
  await $.prompt.submit({ text: 'go on' })
  await start($, 'go on')
  await $.prompt.submit({ text: 'and mind the font' })
  await end($, 'Done, font minded.')
  await reply($, 'a', 'one?')
  await start($, '[Alpha] one?')
  await end($, 'One.')

  expect(await logOf($, 'a')).toEqual(['set up', 'one?', 'One.'])
})

test('a reply sent with Resolve gets its answer in the closed strand', async ($, on) => {
  await talk($, on)
  await reply($, 'a', 'ship it', true)
  await start($, '[Alpha] ship it')
  await end($, 'Shipped.')

  expect(await logOf($, 'a', true)).toEqual(['set up', 'ship it', 'resolved', 'Shipped.'])
})

test('a reply finds its strand though it was renamed since, or shares its title', async ($, on) => {
  await talk($, on, ALPHA, { ...BETA, title: 'Alpha' })
  await reply($, 'b', 'one?')
  await start($, '[Alpha] one?')
  await end($, 'One.')
  await reply($, 'b', 'two?')
  await $.tool.call({ tool: TOOL, strands: [{ id: 'b', title: 'Gamma' }] })
  await start($, '[Alpha] two?')
  await end($, 'Two.')

  expect([await logOf($, 'a'), await logOf($, 'b')]).toEqual([['set up'], ['set up', 'one?', 'One.', 'two?', 'Two.']])
})

test("a subagent's turn takes no strand from the one that started it", async ($, on) => {
  await talk($, on)
  await reply($, 'a', 'one?')
  await start($, '[Alpha] one?')
  await $.turn.start({ text: 'look around', turnId: 'its own', agentId: 'agent' })
  await end($, 'One.')

  expect(await logOf($, 'a')).toEqual(['set up', 'one?', 'One.'])
})

test('a strand moved by the tool in one turn still gets the answer of the next', async ($, on) => {
  await talk($, on)
  await reply($, 'a', 'one?')
  await start($, '[Alpha] one?')
  await $.tool.call({ tool: TOOL, strands: [{ id: 'a', note: 'moved' }] })
  await end($, 'One.')
  await reply($, 'a', 'two?')
  await start($, '[Alpha] two?')
  await end($, 'Two.')

  expect(await logOf($, 'a')).toEqual(['set up', 'one?', 'moved', 'two?', 'Two.'])
})

test('an answer that a clear overtakes leaves nothing behind', async ($, on) => {
  const state = { isCleared: false }
  const written: unknown[] = []
  on('state.get', async (_, e, next) => {
    const stored = await next(e)

    return state.isCleared && e.key === 'touches' ? { value: { ...stored.value, value: { shape: 'touches-1', value: {} } } } : stored
  })
  on('state.set', (_, e, next) => {
    if (state.isCleared && e.key === 'touches') written.push(e.value)

    return next(e)
  })
  await talk($, on)
  await reply($, 'a', 'one?')
  await start($, '[Alpha] one?')
  state.isCleared = true
  await end($, 'One.')

  expect(JSON.stringify(written)).not.toContain('One.')
})

// Three strands that pull alike, so the one that moved last leads: c, b, a. The pane stays up, and `fold` works a card.
const lineUp = async ($: Engine, on: On) => {
  const clock = mock.clock(on)
  on('prompt.submit', (_, e) => ({ text: e.text, ...(e.text.endsWith('] no') ? { drop: 'refused' } : {}) }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  const keyboard = { isInPane: false }
  on('ui.panes', () => ({ value: [{ id: 'Strands', title: 'Strands', isShown: true, isFocused: keyboard.isInPane, isPlaced: true }] }))
  const update = async (...strands: object[]) => {
    await clock.advance(1000)
    await $.tool.call({ tool: TOOL, strands })
  }
  for (const id of ['a', 'b', 'c']) await update({ id, title: id.toUpperCase(), note: 'set up', pull: 1 })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const order = async () =>
    (await ui.findAll({ type: 'Button' })).flatMap(one => (one.key?.startsWith('open:') ? one.key.slice(5) : [])).join(' ')
  const fold = (id: string) => ui.press({ key: `open:${id}` })
  const send = async (id: string, text: string) => {
    await clock.advance(1000)
    await ui.input({ key: `reply:${id}`, text })
  }

  return { ui, update, order, fold, send, keyboard }
}

test('a reply moves no card until the turn it starts has ended', async ($, on) => {
  const { ui, update, order, fold, send } = await lineUp($, on)
  expect(await order()).toBe('c b a')
  await fold('a')
  await send('a', 'go on')
  await fold('a')
  expect(await order()).toBe('c b a')

  await start($, '[A] go on')
  await update({ id: 'a', note: 'on it', pull: 3 })
  await update({ id: 'c', waits: true })
  expect(await order()).toBe('c b a')
  await update({ id: 'c', waits: false, pull: 0 })
  expect(await order()).toBe('c b a')
  await end($, 'Done.')
  expect(await order()).toBe('a b c')
  await ui.unmount()
})

test('strands from before the pane kept an order do not move on the first reply either', async ($, on) => {
  const older: Record<string, unknown> = {
    list: { shape: 'strands-1', value: ['a', 'b'].map(id => ({ id, title: id, note: '', pull: 1, isWaiting: false, isDone: false, isPinned: false })) },
    touches: { shape: 'touches-1', value: { a: [{ at: 1000, by: 'agent' }], b: [{ at: 2000, by: 'agent' }] } },
  }
  mock.clock(on, { now: 9000 })
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('command.register', () => ({ value: { command: 'strands' } }))
  on('tool.register', (_, e) => ({ value: { tool: toolOf(e.name) } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('state.get', async (_, e, next) => {
    const stored = await next(e)
    const value = older[e.key]

    return stored.value?.value === undefined && value !== undefined
      ? { value: { value, version: stored.value?.version ?? 0 } }
      : stored
  })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })

  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const order = async () =>
    (await ui.findAll({ type: 'Button' })).flatMap(one => (one.key?.startsWith('open:') ? one.key.slice(5) : [])).join(' ')
  expect(await order()).toBe('b a')
  await ui.press({ key: 'open:a' })
  await ui.input({ key: 'reply:a', text: 'go on' })
  await ui.press({ key: 'open:a' })
  expect(await order()).toBe('b a')
  await ui.unmount()
})

test('an open card moves with its strand when the turn ends, and stays open', async ($, on) => {
  const { ui, order, fold, send } = await lineUp($, on)
  await fold('a')
  await send('a', 'go on')
  await start($, '[A] go on')
  expect(await order()).toBe('c b a')
  await end($, 'Done.')
  expect(await order()).toBe('a c b')
  expect(await ui.find({ key: 'reply:a:1' })).toBeDefined()
  await ui.unmount()
})

test('words not sent yet in an open card hold the order, and neither deleting them nor folding the card moves one', async ($, on) => {
  const { ui, update, order, fold, send } = await lineUp($, on)
  const type = (text: string) => ui.input({ key: 'reply:a:1', text, kind: 'change' })
  await fold('a')
  await send('a', 'go on')
  await start($, '[A] go on')
  await type('and al')
  await end($, 'Done.')
  expect(await order()).toBe('c b a')
  expect((await ui.find({ key: 'reply:a:1' }))?.props.value).toBe('and al')
  await type('')
  expect(await order()).toBe('c b a')
  await type('and also')
  await fold('a')
  expect(await order()).toBe('c b a')

  await update({ id: 'b', note: 'moved' })
  expect(await order()).toBe('b a c')
  await ui.unmount()
})

test('words left alone in an open card hold the order once, and hold it again once more are typed', async ($, on) => {
  const { ui, update, order, fold } = await lineUp($, on)
  const type = (text: string) => ui.input({ key: 'reply:c', text, kind: 'change' })
  const turn = async (id: string) => {
    await $.prompt.submit({ text: 'go on' })
    await start($, 'go on')
    await update({ id, note: `moved at ${await order()}` })
    await end($, 'Done.')

    return order()
  }
  await fold('c')
  await type('half')
  expect(await turn('a')).toBe('c b a')
  expect(await turn('a')).toBe('a c b')
  expect((await ui.find({ key: 'reply:c' }))?.props.value).toBe('half')
  await type('half a thou')
  expect(await turn('b')).toBe('a c b')
  await type('half a thought')
  await ui.press({ key: 'pin:c' })
  await ui.press({ key: 'pin:c' })
  expect(await turn('a')).toBe('a b c')
  await ui.unmount()
})

test('a box of blanks holds nothing', async ($, on) => {
  const { ui, update, order, fold } = await lineUp($, on)
  await fold('c')
  await ui.input({ key: 'reply:c', text: '  ', kind: 'change' })
  await update({ id: 'a', note: 'moved' })
  expect(await order()).toBe('a c b')
  await ui.unmount()
})

test('a card open under the keyboard holds the order until the keyboard has left the pane', async ($, on) => {
  const { ui, update, order, fold, send, keyboard } = await lineUp($, on)
  keyboard.isInPane = true
  await fold('a')
  await send('a', 'go on')
  await start($, '[A] go on')
  await end($, 'Done.')
  expect(await order()).toBe('c b a')
  keyboard.isInPane = false
  await update({ id: 'b', note: 'moved' })
  expect(await order()).toBe('b a c')
  await ui.unmount()
})

test('a strand that opens while the person types enters below the open card, and goes to its place at the next settle', async ($, on) => {
  const { ui, update, order, fold, keyboard } = await lineUp($, on)
  await $.prompt.submit({ text: 'go on' })
  await start($, 'go on')
  await fold('b')
  await ui.input({ key: 'reply:b', text: 'half', kind: 'change' })
  await update({ id: 'd', title: 'D', note: 'set up', pull: 3 }, { id: 'e', title: 'E', note: 'set up', pull: 2 })
  expect(await order()).toBe('c b d e a')
  await end($, 'Done.')
  expect(await order()).toBe('c b d e a')
  await ui.input({ key: 'reply:b', text: '', kind: 'change' })
  keyboard.isInPane = true
  await update({ id: 'f', title: 'F', note: 'set up', pull: 3 })
  expect(await order()).toBe('c b f d e a')
  keyboard.isInPane = false
  await update({ id: 'f', pull: 0 })
  expect(await order()).toBe('d e c b a f')
  await ui.unmount()
})

for (const isInTurn of [true, false]) test(`a frame drawn before a new strand has its place shows it below the held card too, ${isInTurn ? 'in a turn' : 'between turns'}`, async ($, on) => {
  const frames: string[] = []
  const seen: { order?: () => Promise<string> } = {}
  on('state.set', { plugin: 'chat-strands', key: 'places' }, async (_, e, next) => {
    if (seen.order !== undefined) frames.push(await seen.order())

    return next(e)
  })
  const { ui, update, order, fold } = await lineUp($, on)
  if (isInTurn) {
    await $.prompt.submit({ text: 'go on' })
    await start($, 'go on')
  }
  await fold('b')
  await ui.input({ key: 'reply:b', text: 'half', kind: 'change' })
  seen.order = order
  await update({ id: 'd', title: 'D', note: 'set up', pull: 3 })
  expect(frames).toEqual(['c b d a'])
  await ui.unmount()
})

test('a strand that closes while the person types keeps its slot, its controls and their words until the next settle', async ($, on) => {
  const { ui, update, order, fold, keyboard } = await lineUp($, on)
  const controls = async () => (await Promise.all(['Input', 'Button', 'Select'].map(type => ui.findAll({ type })))).flat().length
  await update({ id: 'z', title: 'Z', done: true })
  await ui.press({ key: 'history' })
  await $.prompt.submit({ text: 'go on' })
  await start($, 'go on')
  await fold('c')
  await fold('b')
  await ui.input({ key: 'reply:b', text: 'half', kind: 'change' })
  const before = await controls()
  await update({ id: 'c', done: true })
  expect(await order()).toBe('c b a z')
  expect(await ui.find({ key: 'reopen:c' })).toBeDefined()
  expect(await controls()).toBe(before)
  await update({ id: 'b', done: true }, { id: 'a', done: true })
  expect((await ui.find({ key: 'reply:b' }))?.props.value).toBe('half')
  expect(await controls()).toBe(before)

  keyboard.isInPane = true
  await ui.input({ key: 'reply:b', text: '', kind: 'change' })
  await end($, 'Done.')
  expect(await order()).toBe('c b a z')
  keyboard.isInPane = false
  await update({ id: 'a', done: false })
  expect(await order()).toBe('a b c z')
  expect(await ui.find({ key: 'reply:b' })).toBeUndefined()
  await ui.unmount()
})

test('a strand reopened from the closed list enters below the card typed in since the last drawing', async ($, on) => {
  const { ui, update, order, fold } = await lineUp($, on)
  await update({ id: 'c', done: true })
  await ui.press({ key: 'history' })
  await fold('c')
  await fold('a')
  await ui.input({ key: 'reply:a', text: 'half', kind: 'change' })
  await ui.press({ key: 'reopen:c' })
  expect(await order()).toBe('b a c')
  await ui.unmount()
})

test('a refused reply from a closed card that kept its slot leaves the closed list folded', async ($, on) => {
  const { ui, update, order, fold, send } = await lineUp($, on)
  await update({ id: 'z', title: 'Z', done: true })
  await $.prompt.submit({ text: 'go on' })
  await start($, 'go on')
  await fold('b')
  await ui.input({ key: 'reply:b', text: 'half', kind: 'change' })
  await update({ id: 'b', done: true })
  await send('b', 'no')
  expect((await ui.findAll({ type: 'Input' })).map(one => one.props.value)).toContain('no')
  expect(await order()).toBe('c b a')
  await ui.unmount()
})

test('a reply queued behind a running turn holds the order until its own turn has ended', async ($, on) => {
  const { ui, order, fold, send } = await lineUp($, on)
  await $.prompt.submit({ text: 'what time is it?' })
  await start($, 'what time is it?')
  await fold('a')
  await send('a', 'go on')
  await fold('a')
  await end($, 'Noon.')
  expect(await order()).toBe('c b a')
  await start($, '[A] go on')
  await end($, 'Done.')
  expect(await order()).toBe('a c b')
  await ui.unmount()
})

test('a pin, another sort and opening the pane order the cards at once', async ($, on) => {
  const { ui, update, order, fold } = await lineUp($, on)
  await $.prompt.submit({ text: 'go on' })
  await start($, 'go on')
  await fold('b')
  await ui.press({ key: 'pin:b' })
  expect(await order()).toBe('b c a')
  await ui.press({ key: 'pin:b' })
  expect(await order()).toBe('b c a')
  await update({ id: 'a', note: 'moved' })
  expect(await order()).toBe('b c a')
  await ui.select({ key: 'order', value: 'moved' })
  expect(await order()).toBe('a b c')
  await update({ id: 'c', note: 'moved' })
  await $.command.run({ command: 'strands', args: '' })
  expect(await order()).toBe('c a b')
  await ui.unmount()
})

test('in a turn a new strand enters at its place, a closed one leaves, and no other moves', async ($, on) => {
  const { ui, update, order, fold } = await lineUp($, on)
  await $.prompt.submit({ text: 'go on' })
  await start($, 'go on')
  await update({ id: 'a', pull: 2 })
  await update({ id: 'd', title: 'D', note: 'set up', pull: 2 })
  expect(await order()).toBe('d c b a')
  await update({ id: 'e', title: 'E', note: 'set up', pull: 0 })
  expect(await order()).toBe('d c b e a')
  await update({ id: 'c', done: true })
  expect(await order()).toBe('d b e a')
  await fold('b')
  await ui.press({ key: 'resolve:b' })
  expect(await order()).toBe('d e a')
  await ui.press({ key: 'history' })
  await fold('b')
  await ui.press({ key: 'reopen:b' })
  await fold('b')
  await ui.press({ key: 'history' })
  expect(await order()).toBe('d e a b')
  await update({ id: 'b', pull: 3 })
  expect(await order()).toBe('d e a b')
  await end($, 'Done.')
  expect(await order()).toBe('b d a e')
  await ui.unmount()
})

test('an update outside a turn orders the cards at once, with a card open too', async ($, on) => {
  const { ui, update, order, fold } = await lineUp($, on)
  await fold('b')
  await update({ id: 'a', note: 'moved' })
  expect(await order()).toBe('a c b')
  await ui.unmount()
})
