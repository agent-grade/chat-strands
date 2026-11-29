import type { Touch } from '../types'

export const HEIGHT = 22

const PAD = 7
const ARROW = 8

const spanOf = (from: number, to: number) => Math.max(to - from, 1)

export const xOf = (at: number, from: number, to: number, width: number): number =>
  PAD + ((at - from) / spanOf(from, to)) * (width - 2 * PAD - ARROW)

export const lane = (
  touches: Touch[],
  from: number,
  to: number,
  width: number,
  colour: string,
  isOpen: boolean,
): string => {
  const mid = HEIGHT / 2
  const xs = touches.map(one => xOf(one.at, from, to, width))
  const parts = [
    `<rect x="0" y="${mid - 5}" width="${width}" height="10" rx="5" fill="#888" fill-opacity="0.18"/>`,
  ]

  if (xs.length > 0) {
    const first = Math.min(...xs)
    const last = Math.max(...xs)

    parts.push(
      `<line x1="${first}" y1="${mid}" x2="${last}" y2="${mid}" stroke="${colour}" stroke-opacity="0.45" stroke-width="3" stroke-linecap="round"/>`,
    )

    if (isOpen) {
      const tip = last + ARROW

      parts.push(
        `<polyline class="arrow" points="${tip - 4},${mid - 4} ${tip},${mid} ${tip - 4},${mid + 4}" fill="none" stroke="${colour}" stroke-opacity="0.45" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`,
      )
    }
  }

  touches.forEach((one, at) => {
    parts.push(
      one.by === 'person'
        ? `<circle class="person" cx="${xs[at]}" cy="${mid}" r="5" fill="${colour}" fill-opacity="0.25" stroke="${colour}" stroke-width="2"/><circle cx="${xs[at]}" cy="${mid}" r="2.5" fill="${colour}"/>`
        : `<circle class="agent" cx="${xs[at]}" cy="${mid}" r="4" fill="${colour}"/>`,
    )
  })

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${HEIGHT}" viewBox="0 0 ${width} ${HEIGHT}">${parts.join('')}</svg>`
}

export const spark = (touches: Touch[], from: number, to: number, cells: number): string => {
  const row = Array.from({ length: cells }, () => '·')

  for (const one of touches) {
    const at = Math.round(((one.at - from) / spanOf(from, to)) * (cells - 1))

    row[at] = one.by === 'person' || row[at] === '●' ? '●' : '•'
  }

  return row.join('')
}

export const clockOf = (ms: number): string => {
  const date = new Date(ms)

  return [date.getHours(), date.getMinutes()].map(n => String(n).padStart(2, '0')).join(':')
}
