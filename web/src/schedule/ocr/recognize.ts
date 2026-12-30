import { fullRows, parseSchedule } from './parser'
import { Box, type RecognizedLine } from './recognized'
import { needsReview, type ParsedSchedule } from './rows'

export class PictureError extends Error {}

const base = import.meta.env.BASE_URL
const MAX_SIDE = 2600
const MIN_WIDTH = 1000

/** Draws the picture at a size the reader handles well: big photos shrink, small screenshots grow. */
async function prepare(file: Blob): Promise<HTMLCanvasElement> {
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throw new PictureError("That file isn't a picture I can read. Try a screenshot or a photo.")
  }
  const long = Math.max(bitmap.width, bitmap.height)
  const scale = long > MAX_SIDE ? MAX_SIDE / long : bitmap.width < MIN_WIDTH ? Math.min(2, 1600 / bitmap.width) : 1
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new PictureError("This browser can't read pictures. Paste your schedule instead.")
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close?.()
  return canvas
}

/** Makes a dark picture light. The second reading loses light text on a dark page. */
function invertIfDark(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')!
  const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
  let light = 0
  for (let i = 0; i < data.length; i += 4 * 101) light += 0.3 * data[i] + 0.6 * data[i + 1] + 0.1 * data[i + 2] < 110 ? -1 : 1
  if (light >= 0) return
  ctx.globalCompositeOperation = 'difference'
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
}

interface TBox {
  x0: number
  y0: number
  x1: number
  y1: number
}
const box = (b: TBox) => new Box(b.x0, b.y0, b.x1, b.y1)

/**
 * Reads the classes in a picture in this browser with Tesseract (served from this site; the picture is never uploaded).
 * The text has the same shape as the text that the phone app gets from Apple's Vision framework.
 */
export async function readPicture(file: Blob, onProgress: (p: number) => void = () => {}, signal?: AbortSignal): Promise<ParsedSchedule> {
  const canvas = await prepare(file)
  const { createWorker, OEM, PSM } = await import('tesseract.js')
  const worker = await createWorker('eng', OEM.LSTM_ONLY, {
    workerPath: `${base}tesseract/worker.min.js`,
    corePath: `${base}tesseract/`,
    langPath: `${base}tesseract/`,
    gzip: true,
    workerBlobURL: false,
    logger: (m) => m.status === 'recognizing text' && onProgress(m.progress),
  }).catch(() => {
    throw new PictureError("The picture reader couldn't start. Check your connection and try again.")
  })
  const stop = () => void worker.terminate()
  signal?.addEventListener('abort', stop)
  const read = async () => {
    const { data } = await worker.recognize(canvas, {}, { blocks: true, text: false })
    if (signal?.aborted) throw new PictureError('Stopped.')
    const lines: RecognizedLine[] = []
    for (const block of data.blocks ?? [])
      for (const para of block.paragraphs)
        for (const line of para.lines) {
          const text = line.text.replace(/\s+/g, ' ').trim()
          if (!text) continue
          lines.push({ text, box: box(line.bbox), confidence: Math.max(0, Math.min(1, line.confidence / 100)), words: line.words.filter((w) => w.text.trim()).map((w) => ({ text: w.text.trim(), box: box(w.bbox) })) })
        }
    return parseSchedule({ width: canvas.width, height: canvas.height, lines })
  }
  try {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT, preserve_interword_spaces: '1' })
    const first = await read()
    if (first.rows.some((r) => !needsReview(r))) return first
    // text in the colored boxes of a calendar is lost without a threshold for each part of the picture
    await worker.setParameters({ thresholding_method: '2' })
    invertIfDark(canvas)
    const second = await read()
    return fullRows(second) > fullRows(first) ? second : first
  } catch (e) {
    if (e instanceof PictureError) throw e
    throw new PictureError("I couldn't read that picture. Try a clearer screenshot.")
  } finally {
    signal?.removeEventListener('abort', stop)
    void worker.terminate().catch(() => {})
  }
}
