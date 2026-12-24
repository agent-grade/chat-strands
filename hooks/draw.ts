import type { Strand, Touch } from '../types'

export const TITLE_X = 35
export const META_END = 255
export const TITLE_MID = 25.4
export const CONTROLS_PAD = 13
export const CONTROLS_H = 26 + CONTROLS_PAD
export const HEAD_H = 75
export const CARD_GAP = 8
export const MIN_WIDTH = 520
const LOG_EVENTS = 8

const HEADER_H = 32
const LEGEND_H = 20
const AXIS_H = 19

export const PAD_X = 15
const TRACK_X = 271
const MID = 37
const TRACK_H = 34
const INSET = 20
const GROUP_R = 7
const MARK_GAP = 1
const RING = 2
const HUES = [28, 45, 210, 350, 180, 265, 305, 95, 150, 330]
const HANDLE_CHARS = 14
const LOG_TEXT_CHARS = 90
const LOG_LINES_EACH = 3
const LOG_LINE_H = 21.1
const ROW_GAP = 5.6
const BODY_PAD = 12.8
const NOTE_LINE_H = 21
const CHAR_PX = 6.8
const LEGEND_CHAR_PX = 6.8
// Advance widths measured in Chrome: "00:00" in the mono face at 12.8, "~" there, "YOU" at 11.52 weight 600.
const TIME_W = 39.56
const TILDE_W = 7.91
const WHO_W = 27.01
const LOG_GAP = 12
const WHO_X = PAD_X + TIME_W + LOG_GAP
const TEXT_X = Math.round((WHO_X + WHO_W + LOG_GAP) * 100) / 100
// The cap-height middle of the pane's title over TITLE_MID, measured in a desktop shot.
const DOT_Y = 23.4
const STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 180, 240, 360, 720, 1440, 2880, 10080].map(minutes => minutes * 60_000)
const MOST_TICKS = 8
// The widest axis label, "00:00" at 11.52 in Chrome (32.61), and the clear gap kept between two.
const LABEL_W = 33
const LABEL_GAP = 12

const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif'
const MONO = 'ui-monospace, "SF Mono", Menlo, Consolas, monospace'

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

const rules = (k: Tokens, hue: number, sl = k.sl) =>
  [
    `.card{fill:${k.panel};stroke:${k.line}}`,
    `.fg{fill:${k.fg}}`,
    `.muted{fill:${k.muted}}`,
    `.muted-ring{fill:none;stroke:${k.muted}}`,
    `.line{stroke:${k.line}}`,
    `.off{fill:${k.line}}`,
    `.soft{fill:${k.soft}}`,
    `.hatch{stroke:${k.hatch}}`,
    `.ring{stroke:${k.panel}}`,
    `.hollow{fill:${k.panel};stroke:hsl(${hue},${sl}%,${k.ll}%)}`,
    `.dash{fill:none;stroke:${k.line}}`,
    `.c{fill:hsl(${hue},${sl}%,${k.ll}%)}`,
    `.c-line{stroke:hsl(${hue},${sl}%,${k.ll}%)}`,
    `.ct{fill:hsl(${hue},${sl}%,${k.lt}%)}`,
    `.chip{fill:${k.fg}}`,
    `.on-chip{fill:${k.panel}}`,
  ].join('')

const style = (hue = 0, sl?: number) =>
  [
    `text{font-family:${FONT};font-variant-numeric:tabular-nums}`,
    `.mono{font-family:${MONO}}`,
    rules(LIGHT, hue, sl),
    `@media (prefers-color-scheme: dark){${rules(DARK, hue, sl)}}`,
  ].join('')

const HATCH =
  '<pattern id="hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">' +
  '<line class="hatch" x1="0.5" y1="0" x2="0.5" y2="7" stroke-width="1" shape-rendering="crispEdges"/></pattern>'

const svg = (width: number, height: number, css: string, parts: string[], top = 0) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 ${top} ${width} ${height}"><style>${css}</style>${parts.join('')}</svg>`

export const hueAt = (place: number): number => HUES[place % HUES.length] ?? 0

export const cut = (text: string, chars: number): string => {
  const points = [...text]

  return points.length <= chars ? text : `${points.slice(0, chars - 1).join('').trimEnd()}…`
}

export const wrap = (text: string, room: number, most = Infinity): string[] => {
  const chars = Math.max(1, room)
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

export const logOf = (events: Touch[]): Touch[] =>
  events
    .filter(one => one.text !== '')
    .slice(-LOG_EVENTS)
    .map(one => ({ ...one, text: cut(one.text, LOG_TEXT_CHARS) }))

// Neither a picture nor a pane takes these, however they are written: one would blank the whole of it.
export const clean = (text: string): string => text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\ufffe\uffff\p{Cs}]/gu, '')

const escape = (text: string): string =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export const clockOf = (ms: number): string => {
  const date = new Date(ms)

  return [date.getHours(), date.getMinutes()].map(n => String(n).padStart(2, '0')).join(':')
}

const dayOf = (ms: number): string => {
  const date = new Date(ms)

  return [date.getMonth() + 1, date.getDate()].map(n => String(n).padStart(2, '0')).join('-')
}

// A time on another day than `today` reads as its date, in the same five characters.
export const momentOf = (ms: number, today: number): string =>
  new Date(ms).toDateString() === new Date(today).toDateString() ? clockOf(ms) : dayOf(ms)

const isOneDay = (...times: number[]): boolean => new Set(times.map(at => new Date(at).toDateString())).size === 1

export const rangeOf = (from: number, to: number, today: number): string => {
  const isSameDay = isOneDay(from, to, today)
  const [start, end] = [from, to].map(at => (isSameDay ? clockOf(at) : `${dayOf(at)} ${clockOf(at)}`))

  return `From ${start} to ${end}`
}

export const liftOf = (strand: Strand): string => {
  const isAgents = strand.pull >= 2

  if (strand.isPinned) {
    return isAgents ? 'lifted by both' : 'lifted by you'
  }

  return isAgents ? 'lifted by the agent' : ''
}

const STATUS_W = { 'waits on you': 74.42, pinned: 40.73, open: 29.92, closed: 39.48 } as const
const CHIP_PAD = 6.4
const MUTED_SL = 12
const HANDLE_CHAR_PX = 7.52
const SUB_GAP = 9.6
const BADGE_Y = 41.7
const BADGE_H = 19
const BADGE_MID = BADGE_Y + BADGE_H / 2
const DOT_ROOM = 12 + SUB_GAP
const FLOW_SHIFT = `translate(${DOT_ROOM} ${Math.round((MID - BADGE_MID) * 100) / 100})`
const MOVED_Y = 68
const FLOW_TRACK_H = 2 * (GROUP_R + RING + 4)
export const FLOW_TOP = MID - FLOW_TRACK_H / 2 - (HEAD_H - MOVED_Y)

const statusOf = (strand: Strand): keyof typeof STATUS_W => {
  if (strand.isDone) return 'closed'
  if (strand.isWaiting) return 'waits on you'
  if (strand.isPinned) return 'pinned'

  return 'open'
}

type Frame = { from: number; to: number; summary: number; width: number; today?: number }

const spanOf = (width: number): number => width - PAD_X - TRACK_X - 2 * INSET

const stepOf = (span: number, lane: number): number =>
  STEPS.find(step => span / step < MOST_TICKS && (step / Math.max(span, 1)) * lane >= LABEL_W + LABEL_GAP) ??
  STEPS[STEPS.length - 1] ??
  60_000

const labelOf = (at: number, from: number, to: number): string => (!isOneDay(from, to) && clockOf(at) === '00:00' ? dayOf(at) : clockOf(at))

// The wall clock counted as if it never changed, so a tick keeps its hour over the days it does.
const wallOf = (at: number): number => at - new Date(at).getTimezoneOffset() * 60_000

const atWall = (wall: number): number => {
  const date = new Date(wall)

  return new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), date.getUTCHours(), date.getUTCMinutes()).getTime()
}

const xOf = (at: number, { from, to, width }: Frame): number =>
  TRACK_X + INSET + ((at - from) / Math.max(to - from, 1)) * spanOf(width)

export const header = (title: string, width: number, updated = 0, today = updated): string =>
  svg(width, HEADER_H, style(), [
    `<text class="fg" x="0" y="23" font-size="20.8" font-weight="600">${escape(title)}</text>`,
    ...(updated === 0 ? [] : [`<text class="muted updated" x="${width}" y="23" font-size="12.8" text-anchor="end">updated ${momentOf(updated, today)}</text>`]),
  ])

export const legend = (hasSummary: boolean, width: number): string => {
  const items: [string, string, number][] = [
    ['<circle class="muted" cx="6" cy="10" r="6"/>', 'yours', 12],
    ['<circle class="muted-ring" cx="6" cy="10" r="5.25" stroke-width="1.5"/>', 'the agent’s', 12],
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

  for (const [icon, label, size] of items) {
    parts.push(
      `<g transform="translate(${x} 0)">${icon}</g>`,
      `<text class="muted" x="${x + size + 6.4}" y="14.5" font-size="13.12">${escape(label)}</text>`,
    )
    x += size + 6.4 + [...label].length * LEGEND_CHAR_PX + 17.6
  }

  return svg(width, LEGEND_H, style(), parts)
}

export const ticksOf = (from: number, to: number, width: number): number[] => {
  const step = stepOf(to - from, spanOf(width))
  const ticks: number[] = []

  for (let wall = Math.floor(wallOf(from) / step) * step; atWall(wall) <= to; wall += step) {
    if (atWall(wall) >= from - step) ticks.push(atWall(wall))
  }

  if (ticks.length >= 2) {
    return ticks
  }

  return to - from < 60_000 ? [to] : [from, to]
}

// A lane that ended before today says so with its first label.
export const axis = (from: number, to: number, width: number, today = to): string =>
  svg(
    width,
    AXIS_H,
    style(),
    ticksOf(from, to, width)
      .map(at => ({ at, x: xOf(at, { from, to, summary: 0, width }) }))
      .filter(({ x }) => x >= TRACK_X && x <= width - PAD_X)
      .reduce<{ at: number; x: number }[]>((kept, one) => {
        const last = kept[kept.length - 1]

        return last === undefined || one.x - last.x >= LABEL_W + LABEL_GAP ? [...kept, one] : kept
      }, [])
      .map(({ at, x }, place) => `<text class="muted" x="${x}" y="13" font-size="11.52" text-anchor="middle">${place === 0 && !isOneDay(to, today) ? dayOf(at) : labelOf(at, from, to)}</text>`),
  )

const bodyOf = (strand: Strand, events: Touch[], { width, to, summary, today = to }: Frame, controls: number, head: number): { parts: string[]; height: number } => {
  const log = logOf(events)
  const isLogged = log.some(one => one.by === 'agent' && one.text === cut(strand.note, LOG_TEXT_CHARS))
  const note = isLogged ? [] : wrap(strand.note, Math.floor((width - 2 * PAD_X) / CHAR_PX))
  const parts: string[] = []
  let y = head + BODY_PAD

  note.forEach(line => {
    parts.push(`<text class="muted note" x="${PAD_X}" y="${y + 14.5}" font-size="13.6">${escape(line)}</text>`)
    y += NOTE_LINE_H
  })

  if (note.length > 0 && log.length > 0) {
    y += BODY_PAD
  }

  log.forEach(one => {
    const isPerson = one.by === 'person'

    parts.push(
      `<text class="muted mono time" x="${one.at < summary ? PAD_X - TILDE_W : PAD_X}" y="${y + 15}" font-size="12.8">${one.at < summary ? '~' : ''}${momentOf(one.at, today)}</text>`,
      `<text class="${isPerson ? 'c' : 'muted'} who" x="${WHO_X}" y="${y + 14.5}" font-size="11.52" letter-spacing="0.58"${isPerson ? ' font-weight="600"' : ''}>${isPerson ? 'YOU' : 'ME'}</text>`,
    )
    wrap(one.text, Math.floor((width - TEXT_X - PAD_X) / CHAR_PX), LOG_LINES_EACH).forEach(line => {
      parts.push(`<text class="fg log" x="${TEXT_X}" y="${y + 15}" font-size="13.6">${escape(line)}</text>`)
      y += LOG_LINE_H
    })
    y += ROW_GAP
  })

  const content = note.length + log.length === 0 ? head : y - (log.length > 0 ? ROW_GAP : 0) + BODY_PAD
  const height = content + controls - head

  return {
    parts:
      height === 0
        ? []
        : [
            `<line class="line" x1="1" y1="${head}" x2="${width - 1}" y2="${head}" stroke-width="1"/>`,
            `<clipPath id="inner"><rect width="${width - PAD_X}" height="${content}"/></clipPath>`,
            `<g clip-path="url(#inner)">${parts.join('')}</g>`,
          ],
    height,
  }
}

const subOf = (strand: Strand, isFlow: boolean): string[] => {
  const handle = strand.handle ?? ''
  const label = handle === '' ? 'no handle' : cut(handle, HANDLE_CHARS - (isFlow ? Math.ceil(DOT_ROOM / HANDLE_CHAR_PX) : 0))
  const size = [...label].length * HANDLE_CHAR_PX + 12.8
  const status = statusOf(strand)
  let x = PAD_X
  const parts = [
    handle === ''
      ? `<rect class="dash" x="${x + 0.5}" y="${BADGE_Y + 0.5}" width="${size - 1}" height="${BADGE_H - 1}" rx="4" stroke-width="1" stroke-dasharray="3 2"/>`
      : `<rect class="ct" x="${x}" y="${BADGE_Y}" width="${size}" height="${BADGE_H}" rx="4"/>`,
    `<text class="${handle === '' ? 'muted' : 'fg'} mono handle" x="${x + 6.4}" y="55.2" font-size="12.16">${escape(label)}</text>`,
  ]

  x += size + SUB_GAP

  if (status === 'waits on you') {
    parts.push(
      `<rect class="chip" x="${x}" y="${BADGE_Y}" width="${STATUS_W[status] + 2 * CHIP_PAD}" height="${BADGE_H}" rx="${BADGE_H / 2}"/>`,
      `<text class="on-chip status" x="${x + CHIP_PAD}" y="55.5" font-size="12.8" textLength="${STATUS_W[status]}" lengthAdjust="spacing">${status}</text>`,
    )
    x += 2 * CHIP_PAD
  } else {
    parts.push(
      `<text class="muted status" x="${x}" y="55.5" font-size="12.8" textLength="${STATUS_W[status]}" lengthAdjust="spacing">${status}</text>`,
    )
  }

  x += STATUS_W[status] + SUB_GAP
  ;[6, 10, 14].forEach((height, at) => {
    parts.push(
      `<rect class="${at < strand.pull ? 'c' : 'off'} bar" x="${x + at * 6}" y="${58.2 - height}" width="4" height="${height}" rx="1"/>`,
    )
  })

  return [
    `<clipPath id="meta"><rect width="${META_END}" height="${HEAD_H}"/></clipPath>`,
    `<g clip-path="url(#meta)">${isFlow ? `<g transform="${FLOW_SHIFT}">${parts.join('')}</g>` : parts.join('')}</g>`,
  ]
}

type Group = { xs: number[]; people: number }

const centreOf = ({ xs }: Group): number => ((xs[0] ?? 0) + (xs[xs.length - 1] ?? 0)) / 2

// Every mark is one size, the size a count needs; who made it is told by fill alone.
const reachOf = (): number => GROUP_R + RING

// Neighbours whose marks would touch merge into one, again until no two touch.
const groupsOf = (xs: number[], bys: Touch['by'][]): Group[] => {
  const groups = xs.map((x, at) => ({ xs: [x], people: bys[at] === 'person' ? 1 : 0 }))

  for (let at = 0; at < groups.length - 1; ) {
    const [left, right] = [groups[at], groups[at + 1]]

    if (left !== undefined && right !== undefined && centreOf(right) - centreOf(left) < 2 * reachOf() + MARK_GAP) {
      groups.splice(at, 2, { xs: [...left.xs, ...right.xs], people: left.people + right.people })
      at = Math.max(0, at - 1)
    } else {
      at += 1
    }
  }

  return groups
}

const markOf = (group: Group): string => {
  const x = Math.round(centreOf(group))
  const count = group.xs.length
  const kind = count > 1 ? 'group' : group.people > 0 ? 'person' : 'agent'
  const label =
    count === 1
      ? ''
      : `<text class="${group.people > 0 ? 'on-chip' : 'c'} count" x="${x}" y="${MID + (count > 99 ? 2.3 : 2.8)}" font-size="${count > 99 ? 6.5 : 8}" font-weight="600" text-anchor="middle">${count > 99 ? '99+' : count}</text>`

  return group.people > 0
    ? `<circle class="c ring ${kind}" cx="${x}" cy="${MID}" r="${GROUP_R + RING / 2}" stroke-width="${RING}"/>${label}`
    : `<circle class="hollow ${kind}" cx="${x}" cy="${MID}" r="${GROUP_R - 0.75}" stroke-width="1.5"/>${label}`
}

const laneOf = (strand: Strand, events: Touch[], frame: Frame, trackH: number): string[] => {
  const trackW = frame.width - PAD_X - TRACK_X
  const trackY = MID - trackH / 2
  const parts = [
    `<clipPath id="track"><rect x="${TRACK_X}" y="${trackY}" width="${trackW}" height="${trackH}" rx="6.5"/></clipPath>`,
    `<rect class="soft" x="${TRACK_X}" y="${trackY}" width="${trackW}" height="${trackH}" rx="6.5"/>`,
  ]

  if (frame.summary > frame.from) {
    const end = Math.min(xOf(Math.min(frame.summary, frame.to), frame), TRACK_X + trackW)

    parts.push(
      `<rect class="summary" x="${TRACK_X}" y="${trackY}" width="${end - TRACK_X}" height="${trackH}" fill="url(#hatch)" clip-path="url(#track)"/>`,
    )
  }

  const order = [...events].sort((a, b) => a.at - b.at)
  const groups = groupsOf(order.map(one => xOf(one.at, frame)), order.map(one => one.by))
  const xs = groups.map(group => Math.round(centreOf(group)))

  if (xs.length > 0) {
    const first = xs[0] ?? 0
    const last = strand.isDone ? (xs[xs.length - 1] ?? first) : Math.max(xOf(frame.to, frame), xs[xs.length - 1] ?? first)

    parts.push(
      `<line class="c-line span" x1="${first}" y1="${MID}" x2="${last}" y2="${MID}" stroke-width="4" stroke-opacity="0.45" stroke-linecap="round"/>`,
    )

    if (!strand.isDone) {
      parts.push(
        `<polygon class="c arrow" points="${last + 2},${MID - 5} ${last + 7},${MID} ${last + 2},${MID + 5}" fill-opacity="0.45"/>`,
      )
    }
  }

  parts.push(...groups.map(markOf))

  return parts
}

// When the strand last moved, under the lane's right end, clear of every badge and of the title.
const movedOf = (events: Touch[], { width, to, today = to }: Frame, y: number): string[] => {
  const last = Math.max(0, ...events.map(one => one.at))

  return last === 0 ? [] : [`<text class="muted mono moved" x="${width - PAD_X}" y="${y}" font-size="11.52" text-anchor="end">${momentOf(last, today)}</text>`]
}

// In the flow layout the pane draws the frame, the title and an open card's controls around the picture.
export const card = (strand: Strand, hue: number, events: Touch[], frame: Frame, isOpen = false, isFlow = false): string => {
  const trackH = isFlow ? FLOW_TRACK_H : TRACK_H
  const lift = (TRACK_H - trackH) / 2
  const body = isOpen ? bodyOf(strand, events, frame, isFlow ? 0 : CONTROLS_H, HEAD_H - lift) : { parts: [], height: 0 }
  const height = HEAD_H - lift + body.height

  return svg(frame.width, isFlow ? height - FLOW_TOP : height + CARD_GAP, style(hue, strand.isDone ? MUTED_SL : undefined), [
    `<defs>${HATCH}</defs>`,
    ...(isFlow ? [] : [`<rect class="card" x="0.5" y="0.5" width="${frame.width - 1}" height="${height - 1}" rx="10" stroke-width="1"/>`]),
    `<circle class="c dot" cx="${PAD_X + 6}" cy="${isFlow ? MID : DOT_Y}" r="6"/>`,
    ...subOf(strand, isFlow),
    ...laneOf(strand, events, frame, trackH),
    ...movedOf(events, frame, MOVED_Y - lift),
    ...body.parts,
  ], isFlow ? FLOW_TOP : 0)
}
