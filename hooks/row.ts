import type { Strand, Touch } from '../types'

export const TITLE_CHARS = 24
export const LOG_EVENTS = 8

const WIDTH = 720
const ROW_HEIGHT = 64
const AXIS_HEIGHT = 18
const TRACK_X = 271
const TRACK_W = 437
const TRACK_Y = 18
const TRACK_H = 28
const INSET = 12
const ARROW = 18
const BARS_X = 247
const LEFT_W = BARS_X - 6
const CHAR_PX = 6.6
const FIVE_MINUTES = 5 * 60_000
const NOTE_CHARS = 105
const LOG_TEXT_CHARS = 90
const LOG_CHARS = 92
const LOG_LINES_EACH = 3
const LINE_H = 20

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif'
const MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace'
const CHIP = 'waits on you'

export const hueOf = (id: string): number =>
  [...id].reduce((hash, char) => (hash * 31 + (char.codePointAt(0) ?? 0)) % 360, 7)

export const cut = (text: string, chars: number): string => {
  const points = [...text]

  return points.length <= chars ? text : `${points.slice(0, chars - 1).join('').trimEnd()}…`
}

export const wrap = (text: string, chars: number, most = Infinity): string[] => {
  const lines: string[] = []

  for (const paragraph of text.split('\n')) {
    let line = ''

    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      let rest = [...word]

      while (rest.length > chars) {
        if (line !== '') {
          lines.push(line)
          line = ''
        }
        lines.push(rest.slice(0, chars).join(''))
        rest = rest.slice(chars)
      }

      const next = line === '' ? rest.join('') : `${line} ${rest.join('')}`

      if ([...next].length > chars) {
        lines.push(line)
        line = rest.join('')
      } else {
        line = next
      }
    }

    if (line !== '') {
      lines.push(line)
    }
  }

  if (lines.length <= most) {
    return lines
  }

  const kept = lines.slice(0, most)
  const last = [...(kept[most - 1] ?? '')]

  kept[most - 1] = `${last.slice(0, chars - 1).join('').trimEnd()}…`

  return kept
}

const ACTIONS = ['resolved', 'pinned', 'unpinned']

const lineOf = (one: Touch): string =>
  one.by === 'person' && !ACTIONS.includes(one.text)
    ? `"${cut(one.text, LOG_TEXT_CHARS - 2)}"`
    : cut(one.text, LOG_TEXT_CHARS)

export const logOf = (events: Touch[]): Touch[] =>
  events
    .filter(one => one.text !== '')
    .slice(-LOG_EVENTS)
    .map(one => ({ ...one, text: lineOf(one) }))

const escape = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const xOf = (at: number, from: number, to: number): number =>
  TRACK_X + INSET + ((at - from) / Math.max(to - from, 1)) * (TRACK_W - 2 * INSET - ARROW)

export const clockOf = (ms: number): string => {
  const date = new Date(ms)

  return [date.getHours(), date.getMinutes()].map(n => String(n).padStart(2, '0')).join(':')
}

export const liftOf = (strand: Strand): string => {
  const isAgents = strand.pull >= 2

  if (strand.isPinned) {
    return isAgents ? 'lifted by both' : 'lifted by you'
  }

  return isAgents ? 'lifted by the agent' : ''
}

const style = (hue: number) =>
  [
    `text{font-family:${FONT}}`,
    `.mono{font-family:${MONO};font-variant-numeric:tabular-nums}`,
    '.who{letter-spacing:.05em}',
    '.rule{stroke:#d9dee6}',
    '.card{fill:#ffffff;stroke:#d9dee6}',
    '.title{fill:#171a21}',
    '.muted{fill:#5d6675}',
    '.track{fill:#eceff4}',
    '.off{fill:#d9dee6}',
    '.ring{stroke:#ffffff}',
    '.chip{fill:hsl(38,92%,50%);fill-opacity:.18}',
    '.chip-text{fill:#7a4a00}',
    `.tint{fill:hsl(${hue},58%,44%)}`,
    `.tint-line{stroke:hsl(${hue},58%,44%)}`,
    '@media (prefers-color-scheme: dark){',
    '.card{fill:#1a1e26;stroke:#2c333f}',
    '.rule{stroke:#2c333f}',
    '.title{fill:#e8ebf0}',
    '.muted{fill:#98a2b1}',
    '.track{fill:#222833}',
    '.off{fill:#2c333f}',
    '.ring{stroke:#1a1e26}',
    '.chip-text{fill:#f3c56b}',
    `.tint{fill:hsl(${hue},62%,66%)}`,
    `.tint-line{stroke:hsl(${hue},62%,66%)}`,
    '}',
  ].join('')

const svg = (height: number, css: string, parts: string[]) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${height}"><style>${css}</style>${parts.join('')}</svg>`

const bodyOf = (strand: Strand, events: Touch[]): { parts: string[]; height: number } => {
  const note = wrap(strand.note, NOTE_CHARS)
  const log = logOf(events)

  if (note.length === 0 && log.length === 0) {
    return { parts: [], height: 0 }
  }

  const parts = [`<line class="rule" x1="1" y1="${ROW_HEIGHT}" x2="${WIDTH - 1}" y2="${ROW_HEIGHT}" stroke-width="1"/>`]
  let y = ROW_HEIGHT + 12

  note.forEach(line => {
    parts.push(`<text class="title" x="16" y="${y + 15}" font-size="14">${escape(line)}</text>`)
    y += LINE_H
  })

  if (note.length > 0 && log.length > 0) {
    y += 10
  }

  log.forEach(one => {
    const isPerson = one.by === 'person'

    parts.push(
      `<text class="muted mono" x="16" y="${y + 15}" font-size="12">${clockOf(one.at)}</text>`,
      `<text class="${isPerson ? 'tint' : 'muted'} who" x="64" y="${y + 15}" font-size="11"${isPerson ? ' font-weight="700"' : ''}>${isPerson ? 'YOU' : 'ME'}</text>`,
    )
    wrap(one.text, LOG_CHARS, LOG_LINES_EACH).forEach(line => {
      parts.push(`<text class="title" x="104" y="${y + 15}" font-size="14">${escape(line)}</text>`)
      y += LINE_H
    })
    y += 6
  })

  return {
    parts: [
      `<clipPath id="inner"><rect width="${WIDTH - 12}" height="100%"/></clipPath>`,
      `<g clip-path="url(#inner)">${parts.join('')}</g>`,
    ],
    height: y + 6 - ROW_HEIGHT,
  }
}

export const row = (strand: Strand, events: Touch[], from: number, to: number, isOpen = false): string => {
  const mid = TRACK_Y + TRACK_H / 2
  const lift = liftOf(strand)
  const body = isOpen ? bodyOf(strand, events) : { parts: [], height: 0 }
  const height = ROW_HEIGHT + body.height
  const parts = [
    `<rect class="card" x="0.5" y="0.5" width="${WIDTH - 1}" height="${height - 1}" rx="10" stroke-width="1"/>`,
    '<circle class="tint" cx="20.5" cy="21.5" r="4.5"/>',
    `<clipPath id="left"><rect width="${LEFT_W}" height="${ROW_HEIGHT}"/></clipPath>`,
    `<text class="title" x="32" y="27" font-size="16" font-weight="600" clip-path="url(#left)">${escape(cut(strand.title, TITLE_CHARS))}</text>`,
  ]
  const bottom = TRACK_Y + TRACK_H / 2 + 7
  let x = 16

  if (strand.isWaiting) {
    const width = CHIP.length * CHAR_PX + 12

    parts.push(
      `<rect class="chip" x="${x}" y="35" width="${width}" height="17" rx="4"/>`,
      `<text class="chip-text" x="${x + 6}" y="47.5" font-size="12" clip-path="url(#left)">${CHIP}</text>`,
    )
    x += width + 8
  }

  if (lift !== '') {
    parts.push(`<text class="muted" x="${x}" y="47.5" font-size="12" clip-path="url(#left)">${lift}</text>`)
  }

  ;[6, 10, 14].forEach((height, at) => {
    parts.push(
      `<rect class="${at < strand.pull ? 'tint' : 'off'}" x="${BARS_X + at * 6}" y="${bottom - height}" width="4" height="${height}" rx="1"/>`,
    )
  })

  parts.push(`<rect class="track" x="${TRACK_X}" y="${TRACK_Y}" width="${TRACK_W}" height="${TRACK_H}" rx="6"/>`)

  const xs = events.map(one => xOf(one.at, from, to))

  if (xs.length > 0) {
    const first = Math.min(...xs)
    const last = Math.max(...xs)
    const end = strand.isDone ? last : last + 10

    parts.push(
      `<line class="tint-line" x1="${first}" y1="${mid}" x2="${end}" y2="${mid}" stroke-width="4" stroke-opacity="0.45" stroke-linecap="round"/>`,
    )

    if (!strand.isDone) {
      parts.push(
        `<polygon class="tint arrow" points="${last + 10},${mid - 5} ${last + 17},${mid} ${last + 10},${mid + 5}" fill-opacity="0.45"/>`,
      )
    }
  }

  events.forEach((one, at) => {
    parts.push(
      `<circle class="tint ring ${one.by}" cx="${xs[at]}" cy="${mid}" r="${one.by === 'person' ? 7 : 5}" stroke-width="2"/>`,
    )
  })

  return svg(height, style(hueOf(strand.id)), [...parts, ...body.parts])
}

export const ticksOf = (from: number, to: number): number[] => {
  const count = to - from < FIVE_MINUTES ? 2 : 5

  return Array.from({ length: count }, (_, at) => from + ((to - from) * at) / (count - 1))
}

export const axis = (from: number, to: number): string =>
  svg(
    AXIS_HEIGHT,
    `text{font-family:${FONT};font-variant-numeric:tabular-nums;fill:#5d6675}@media (prefers-color-scheme: dark){text{fill:#98a2b1}}`,
    ticksOf(from, to).map(
      at => `<text x="${xOf(at, from, to)}" y="13" font-size="11" text-anchor="middle">${clockOf(at)}</text>`,
    ),
  )
