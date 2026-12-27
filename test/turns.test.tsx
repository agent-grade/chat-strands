import { expect, mock, test } from 'claude-code/testing'

import { PANE, TOOL } from './kit'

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
