import type { Strand, Touch } from '../types'

export const TITLE_CHARS = 24
const LOG_EVENTS = 8

export const WIDTH = 720
export const HEAD_H = 72
const HEADER_H = 56
const LEGEND_H = 20
const AXIS_H = 19

const PAD_X = 14
const META_W = 240
const TRACK_X = PAD_X + META_W + 16
const TRACK_W = WIDTH - PAD_X - TRACK_X
const TRACK_H = 35
const TRACK_Y = (HEAD_H - TRACK_H) / 2
const MID = TRACK_Y + TRACK_H / 2
const INSET = 10
const ARROW = 14
const HANDLE_CHARS = 14
const NOTE_CHARS = 100
const LOG_TEXT_CHARS = 90
const LOG_CHARS = 76
const LOG_LINES_EACH = 3
const LOG_LINE_H = 22.3
const NOTE_LINE_H = 21
const WHO_X = PAD_X + 54 + 9.6
const TEXT_X = WHO_X + 67 + 9.6
const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 180, 240, 360, 720].map(minutes => minutes * 60_000)
const MOST_TICKS = 7

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif'
const MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace'

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

type Tokens = {
  panel: string
  fg: string
  muted: string
  line: string
  soft: string
  hatch: string
  sl: number
  ll: number
  lt: number
}

const LIGHT: Tokens = {
  panel: '#ffffff',
  fg: '#171a21',
  muted: '#5d6675',
  line: '#d9dee6',
  soft: '#eceff4',
  hatch: '#c9cfd9',
  sl: 58,
  ll: 44,
  lt: 90,
}

const DARK: Tokens = {
  panel: '#1a1e26',
  fg: '#e8ebf0',
  muted: '#98a2b1',
  line: '#2c333f',
  soft: '#222833',
  hatch: '#3a4250',
  sl: 62,
  ll: 66,
  lt: 22,
}

const rules = (k: Tokens, hue: number) =>
  [
    `.card{fill:${k.panel};stroke:${k.line}}`,
    `.fg{fill:${k.fg}}`,
    `.muted{fill:${k.muted}}`,
    `.line{stroke:${k.line}}`,
    `.off{fill:${k.line}}`,
    `.soft{fill:${k.soft}}`,
    `.hatch{stroke:${k.hatch}}`,
    `.ring{stroke:${k.panel}}`,
    `.dash{fill:none;stroke:${k.line}}`,
    `.c{fill:hsl(${hue},${k.sl}%,${k.ll}%)}`,
    `.c-line{stroke:hsl(${hue},${k.sl}%,${k.ll}%)}`,
    `.ct{fill:hsl(${hue},${k.sl}%,${k.lt}%)}`,
  ].join('')

const style = (hue = 0) =>
  [
    `text{font-family:${FONT}}`,
    `.mono{font-family:${MONO};font-variant-numeric:tabular-nums}`,
    rules(LIGHT, hue),
    `@media (prefers-color-scheme: dark){${rules(DARK, hue)}}`,
  ].join('')

const HATCH =
  '<pattern id="hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">' +
  '<line class="hatch" x1="0.5" y1="0" x2="0.5" y2="7" stroke-width="1"/></pattern>'

const svg = (height: number, css: string, parts: string[]) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${height}"><style>${css}</style>${parts.join('')}</svg>`

const hueOf = (id: string): number =>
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

export const clockOf = (ms: number): string => {
  const date = new Date(ms)

  return [date.getHours(), date.getMinutes()].map(n => String(n).padStart(2, '0')).join(':')
}

export const dayOf = (ms: number): string => {
  const date = new Date(ms)

  return `${DAYS[date.getDay()]}, ${date.getDate()} ${MONTHS[date.getMonth()]} ${date.getFullYear()}`
}

export const liftOf = (strand: Strand): string => {
  const isAgents = strand.pull >= 2

  if (strand.isPinned) {
    return isAgents ? 'lifted by both' : 'lifted by you'
  }

  return isAgents ? 'lifted by the agent' : ''
}

const statusOf = (strand: Strand): string => {
  if (strand.isWaiting) return 'waits on you'
  if (strand.isPinned) return 'pinned'

  return 'open'
}

type Span = { from: number; to: number; summary: number }

const xOf = (at: number, { from, to }: Span): number =>
  TRACK_X + INSET + ((at - from) / Math.max(to - from, 1)) * (TRACK_W - 2 * INSET - ARROW)

export const header = (eyebrow: string, title: string): string =>
  svg(HEADER_H, style(), [
    `<text class="muted" x="0" y="13.5" font-size="12" letter-spacing="0.96">${escape(eyebrow.toUpperCase())}</text>`,
    `<text class="fg" x="0" y="49" font-size="20.8" font-weight="600">${escape(title)}</text>`,
  ])

const LEGEND_CHAR_PX = 6.8

export const legend = (hasSummary: boolean): string => {
  const items: [string, string, number][] = [
    ['<circle class="muted" cx="6" cy="10" r="6"/>', 'yours', 12],
    ['<circle class="muted" cx="4" cy="10" r="4"/>', 'the agent’s', 8],
    ...(hasSummary
      ? [
          [
            '<rect class="soft" y="4" width="26" height="12" rx="3"/><rect y="4" width="26" height="12" rx="3" fill="url(#hatch)"/>',
            'reaches the agent only as a summary',
            26,
          ] as [string, string, number],
        ]
      : []),
  ]
  const parts = [`<defs>${HATCH}</defs>`]
  let x = 0

  for (const [icon, label, width] of items) {
    parts.push(
      `<g transform="translate(${x} 0)">${icon}</g>`,
      `<text class="muted" x="${x + width + 6.4}" y="14.5" font-size="13.12">${escape(label)}</text>`,
    )
    x += width + 6.4 + [...label].length * LEGEND_CHAR_PX + 17.6
  }

  return svg(LEGEND_H, style(), parts)
}

export const ticksOf = (from: number, to: number): number[] => {
  const step = STEPS.find(one => (to - from) / one < MOST_TICKS) ?? STEPS[STEPS.length - 1] ?? 60_000
  const offset = new Date(from).getTimezoneOffset() * 60_000
  const ticks: number[] = []

  for (let at = Math.ceil((from - offset) / step) * step + offset; at <= to; at += step) {
    ticks.push(at)
  }

  if (ticks.length >= 2) {
    return ticks
  }

  return to - from < 60_000 ? [to] : [from, to]
}

export const axis = (from: number, to: number): string =>
  svg(
    AXIS_H,
    style(),
    ticksOf(from, to).map(
      at =>
        `<text class="muted mono" x="${xOf(at, { from, to, summary: 0 })}" y="13" font-size="11.52" text-anchor="middle">${clockOf(at)}</text>`,
    ),
  )

const bodyOf = (strand: Strand, events: Touch[]): { parts: string[]; height: number } => {
  const note = wrap(strand.note, NOTE_CHARS)
  const log = logOf(events)

  if (note.length === 0 && log.length === 0) {
    return { parts: [], height: 0 }
  }

  const parts = [`<line class="line" x1="1" y1="${HEAD_H}" x2="${WIDTH - 1}" y2="${HEAD_H}" stroke-width="1"/>`]
  let y = HEAD_H + 12.8

  note.forEach(line => {
    parts.push(`<text class="muted note" x="${PAD_X}" y="${y + 14.5}" font-size="13.6">${escape(line)}</text>`)
    y += NOTE_LINE_H
  })

  if (note.length > 0 && log.length > 0) {
    y += 12.8
  }

  log.forEach(one => {
    const isPerson = one.by === 'person'

    parts.push(
      `<text class="muted mono" x="${PAD_X}" y="${y + 15.5}" font-size="12.8">${clockOf(one.at)}</text>`,
      `<text class="${isPerson ? 'c' : 'muted'} who" x="${WHO_X}" y="${y + 15}" font-size="11.52" letter-spacing="0.58"${isPerson ? ' font-weight="600"' : ''}>${isPerson ? 'YOU' : 'ME'}</text>`,
    )
    wrap(one.text, LOG_CHARS, LOG_LINES_EACH).forEach(line => {
      parts.push(`<text class="fg log" x="${TEXT_X}" y="${y + 16}" font-size="14.4">${escape(line)}</text>`)
      y += LOG_LINE_H
    })
    y += 5.6
  })

  return {
    parts: [
      `<clipPath id="inner"><rect width="${WIDTH - PAD_X}" height="100%"/></clipPath>`,
      `<g clip-path="url(#inner)">${parts.join('')}</g>`,
    ],
    height: y - 5.6 + 14.4 - HEAD_H,
  }
}

const subOf = (strand: Strand): string[] => {
  const handle = strand.handle ?? ''
  const label = handle === '' ? 'no handle' : cut(handle, HANDLE_CHARS)
  const width = [...label].length * 7.3 + 12.8
  const status = statusOf(strand)
  let x = PAD_X
  const parts = [
    handle === ''
      ? `<rect class="dash" x="${x + 0.5}" y="41.5" width="${width - 1}" height="18" rx="4" stroke-width="1" stroke-dasharray="3 2"/>`
      : `<rect class="ct" x="${x}" y="41" width="${width}" height="19" rx="4"/>`,
    `<text class="${handle === '' ? 'muted' : 'fg'} mono handle" x="${x + 6.4}" y="54.5" font-size="12.16">${escape(label)}</text>`,
  ]

  x += width + 9.6
  parts.push(`<text class="muted status" x="${x}" y="54.5" font-size="12.8">${status}</text>`)
  x += [...status].length * 6.6 + 9.6
  ;[6, 10, 14].forEach((height, at) => {
    parts.push(
      `<rect class="${at < strand.pull ? 'c' : 'off'} bar" x="${x + at * 6}" y="${57 - height}" width="4" height="${height}" rx="1"/>`,
    )
  })

  return [`<clipPath id="meta"><rect width="${PAD_X + META_W}" height="${HEAD_H}"/></clipPath>`, `<g clip-path="url(#meta)">${parts.join('')}</g>`]
}

const laneOf = (strand: Strand, events: Touch[], span: Span): string[] => {
  const parts = [
    `<clipPath id="track"><rect x="${TRACK_X}" y="${TRACK_Y}" width="${TRACK_W}" height="${TRACK_H}" rx="6"/></clipPath>`,
    `<rect class="soft" x="${TRACK_X}" y="${TRACK_Y}" width="${TRACK_W}" height="${TRACK_H}" rx="6"/>`,
  ]

  if (span.summary > span.from) {
    const end = Math.min(xOf(Math.min(span.summary, span.to), span), TRACK_X + TRACK_W)

    parts.push(
      `<rect class="summary" x="${TRACK_X}" y="${TRACK_Y}" width="${end - TRACK_X}" height="${TRACK_H}" fill="url(#hatch)" clip-path="url(#track)"/>`,
    )
  }

  const xs = events.map(one => xOf(one.at, span))

  if (xs.length > 0) {
    const first = Math.min(...xs)
    const last = strand.isDone ? Math.max(...xs) : xOf(span.to, span)

    parts.push(
      `<line class="c-line span" x1="${first}" y1="${MID}" x2="${last}" y2="${MID}" stroke-width="4" stroke-opacity="0.45" stroke-linecap="round"/>`,
    )

    if (!strand.isDone) {
      parts.push(
        `<polygon class="c arrow" points="${last + 2},${MID - 5} ${last + 7},${MID} ${last + 2},${MID + 5}" fill-opacity="0.45"/>`,
      )
    }
  }

  events.forEach((one, at) => {
    parts.push(
      `<circle class="c ring ${one.by}" cx="${xs[at]}" cy="${MID}" r="${one.by === 'person' ? 8 : 6}" stroke-width="2"/>`,
    )
  })

  return parts
}

export const card = (strand: Strand, events: Touch[], span: Span, isOpen = false): string => {
  const body = isOpen ? bodyOf(strand, events) : { parts: [], height: 0 }
  const height = HEAD_H + body.height

  return svg(height, style(hueOf(strand.id)), [
    `<defs>${HATCH}</defs>`,
    `<rect class="card" x="0.5" y="0.5" width="${WIDTH - 1}" height="${height - 1}" rx="10" stroke-width="1"/>`,
    `<circle class="c dot" cx="${PAD_X + 5.6}" cy="24.4" r="5.6"/>`,
    `<text class="fg title" x="${PAD_X + 19.2}" y="29.5" font-size="16" font-weight="600" clip-path="url(#meta)">${escape(cut(strand.title, TITLE_CHARS))}</text>`,
    ...subOf(strand),
    ...laneOf(strand, events, span),
    ...body.parts,
  ])
}
