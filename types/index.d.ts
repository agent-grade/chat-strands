export type Strand = {
  id: string
  title: string
  note: string
  pull: number
  isWaiting: boolean
  isPinned: boolean
  isDone: boolean
}

export type Touch = {
  at: number
  by: 'agent' | 'person'
}

declare module 'claude-code' {
  interface PluginState {
    strands: {
      list: Shaped<Strand[]>
      closed: Shaped<string[]>
      pins: Shaped<Record<string, boolean>>
      touches: Shaped<Record<string, Touch[]>>
      drawn: number
    }
  }
}
