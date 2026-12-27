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

export const TOOL = 'mcp__chat-strands__update'
