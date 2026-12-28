import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readPicture } from '../src/schedule/ocr/recognize'

/** What the reader finds in each reading of a picture, one string for each line, and what it is told to do. */
const reader = vi.hoisted(() => ({ readings: [] as string[][], steps: [] as string[] }))

vi.mock('tesseract.js', () => {
  const line = (text: string, i: number) => {
    let x = 40
    const words = text.split(' ').map((word) => ({ text: word, bbox: { x0: x, y0: 60 * i, x1: (x += 12 * word.length), y1: 60 * i + 24 }, next: (x += 12) }))
    return { text, words, confidence: 95, bbox: { x0: 40, y0: 60 * i, x1: x - 12, y1: 60 * i + 24 } }
  }
  const worker = {
    setParameters: async (set: Record<string, string>) => void (set.thresholding_method && reader.steps.push(`threshold ${set.thresholding_method}`)),
    recognize: async () => {
      reader.steps.push('read')
      return { data: { blocks: [{ paragraphs: [{ lines: reader.readings.shift()!.map(line) }] }] } }
    },
    terminate: async () => void reader.steps.push('end'),
  }
  return { createWorker: async () => worker, OEM: {}, PSM: {} }
})

/** Reads a picture of one shade. */
async function read(shade: number, ...readings: string[][]) {
  Object.assign(reader, { readings, steps: [] })
  const page = { drawImage() {}, fillRect: () => void reader.steps.push('invert'), getImageData: () => ({ data: new Uint8ClampedArray(4040).fill(shade) }) }
  vi.stubGlobal('createImageBitmap', async () => ({ width: 1200, height: 900 }))
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => page }) })
  const { rows } = await readPicture(new Blob())
  return rows.map((r) => [r.course, r.days.join(''), r.start, r.end, r.location].join(' '))
}

describe('reading a picture', () => {
  const LECTURE = 'CSE 30 - 01 MWF 9:20AM - 10:25AM Soc Sci 2 075'
  const SEMINAR = 'MATH 19A - 02 TuTh 5:20PM - 6:55PM Crown Clrm 208'

  beforeEach(() => vi.unstubAllGlobals())

  it('ends after one reading with a complete class', async () => {
    expect(await read(255, [LECTURE, 'MATH 19A'], [LECTURE, SEMINAR])).toEqual(['CSE 30 024 09:20 10:25 Soc Sci 2 075'])
    expect(reader.steps).toEqual(['read', 'end'])
  })

  it('has a second reading if no class is complete', async () => {
    const NAMES = ['Mon Tue Wed Thu Fri', '9 AM', 'CSE 30']
    expect(await read(255, NAMES, [LECTURE, SEMINAR])).toEqual(['CSE 30 024 09:20 10:25 Soc Sci 2 075', 'MATH 19A 13 17:20 18:55 Crown Clrm 208'])
    expect(reader.steps).toEqual(['read', 'threshold 2', 'read', 'end'])
    expect(await read(30, NAMES, [LECTURE])).toEqual(['CSE 30 024 09:20 10:25 Soc Sci 2 075'])
    expect(reader.steps).toEqual(['read', 'threshold 2', 'invert', 'read', 'end'])
  })

  it('keeps the first reading if the second finds no more classes', async () => {
    const early = LECTURE.replace('9:20AM - 10:25AM', '5:20AM - 6:25AM')
    for (const second of [[], ['MATH 19A TuTh 5:20PM'], [SEMINAR]]) expect(await read(255, [early], second)).toEqual(['CSE 30 024 05:20 06:25 Soc Sci 2 075'])
    expect(reader.steps).toEqual(['read', 'threshold 2', 'read', 'end'])
  })
})
