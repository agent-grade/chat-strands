export type Strand = {
  id: string
  title: string
  note: string
  pull: number
  isWaiting: boolean
  isPinned: boolean
  isDone: boolean
}

declare module 'claude-code' {
  interface PluginState {
    strands: {
      list: Shaped<Strand[]>
      closed: Shaped<string[]>
      drawn: number
    }
  }
}
