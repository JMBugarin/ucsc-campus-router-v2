// Reads METRO's GTFS zip. Needs the `unzip` command.
import { execFileSync } from 'node:child_process'

function parseCsv(text) {
  const rows = []
  let row = [], cell = '', q = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (q) {
      if (c === '"' && text[i + 1] === '"') (cell += '"', i++)
      else if (c === '"') q = false
      else cell += c
    } else if (c === '"') q = true
    else if (c === ',') (row.push(cell), (cell = ''))
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++
      row.push(cell); cell = ''
      if (row.length > 1 || row[0] !== '') rows.push(row)
      row = []
    } else cell += c
  }
  if (cell || row.length) (row.push(cell), rows.push(row))
  const head = rows.shift().map((h) => h.replace(/^\uFEFF/, ''))
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])))
}

export const gtfs = (zip) => (name) => parseCsv(execFileSync('unzip', ['-p', zip, name], { maxBuffer: 1 << 30 }).toString('utf8'))
export function secs(t) {
  const [, h, m, s] = /^\s*(\d+):(\d\d):(\d\d)\s*$/.exec(t) ?? []
  if (!s) throw new Error(`The METRO file has "${t}" for a time`)
  return +h * 3600 + +m * 60 + +s
}
