export const PANE = {
  plugin: 'chat-strands',
  component: 'Pane',
  requestId: 'Strands',
  props: {
    title: 'Strands',
    isFocused: false,
    bodyColumns: 40,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

// The full name the engine makes of a tool's own.
export const toolOf = <Name extends string>(name: Name) => `mcp__${PANE.plugin}__${name}` as const

export const TOOL = toolOf('update')
