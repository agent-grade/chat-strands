export type Strand = {
  id: string
  title: string
  note: string
  handle?: string
  pull: number
  isWaiting: boolean
  isPinned: boolean
  isDone: boolean
}

export type Touch = {
  at: number
  by: 'agent' | 'person'
  text: string
}

export type Order = 'started' | 'moved' | 'pull'

declare module 'claude-code' {
  interface PluginState {
    'chat-strands': {
      list: Shaped<Strand[]>
      closed: Shaped<string[]>
      pins: Shaped<Record<string, boolean>>
      touches: Shaped<Record<string, Touch[]>>
      opened: Shaped<string[]>
      reopened: Shaped<string[]>
      history: boolean
      order: Order
      places: Shaped<string[]>
      drawn: number
      compacted: number
    }
  }
}
