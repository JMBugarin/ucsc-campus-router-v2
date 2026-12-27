/** Sets apart the days, the time, the room and the marks between them. A port of the phone app's separators.ts. */
import { changeNames, findDayLists, findDays, findLoneTime, findTimeRange, HOUR, MINUTE } from './fields'
import { Token, VisualLine } from './layout'
import { Box } from './recognized'

const CLOCK = `${HOUR}\\s*[:.;]\\s*${MINUTE}`
// What a reader makes of a printed bar, and of a bullet. A 1 can also be a bar, but it may belong to the time.
const BAR = '(?:(?:[lJ]|(?<!Fr)i|(?<!FR)I)?[|[\\]Ịị]+(?:[lJiI](?=[A-Z]))?|[lJ]|(?<!Fr)i|(?<!FR)I)'
const BULLET = `(?:[•·+*«»]|(?<=[MTRF])e|\\.(?=[A-Z]|\\s*${CLOCK}))`
const DAY = '(?:M(?:on?|ON?)?|T(?:ues?|UES?|hu(?:rs?)?|HU(?:RS?)?|[uUhH])?|W(?:ed?|ED?)?|R|F(?:ri?|RI?)?|S(?:at?|AT?|un?|UN?)|E)'
const MARK = `(?:[/&]?(?:${BAR}|${BULLET})[/&]?|[,/&]|1(?=\\s*[A-Z]))`

// The time right after the days. In `M110: 9:20`, `M110;11 AM` and `W2: 12345` the letter and the number are a room.
const TIME_NEXT = `(?!(?<=\\S)${HOUR}(?:\\s+[:.;]|[:.;]\\s)|(?<=1)${HOUR};)(?=${CLOCK}(?![0-9/]|\\s?[:.;]\\s?[0-9]{2}(?!\\s?[:.;])))`

const SPLIT_TEN = /(?<![0-9])1 0(?=[:.;][0-9O]{2})/g
const DAYS_BEFORE_TIME = new RegExp(`(?<![A-Za-z0-9])(${DAY}(?:\\s*(?:${MARK}\\s*)?${DAY}){0,12})\\s*(${MARK}|-(?!1\\s))?\\s*(1\\s*)?(?!(?<=FR)I|(?<=Fr)i)${TIME_NEXT}`, 'g')
// A short word can be a name or a code instead of days and a bar: `Wei`, `MRI`, `F1` or `MIT`.
const SHORT_WORD = `(?<!\\S)(?!${DAY}\\s)(?:${DAY}|[MTWRFSE]{2})(?:[/&]?[lJiIe\\]]|1)\\s`
const NAME_AND_BAR = new RegExp(`(?<!\\S)(?!${DAY}\\s)(?:${DAY}|[MTWRFSE]{2})[lie]\\s?(?:1\\s+|[|\\]I]\\s*)1?$`)
const PLAIN_DAYS = `(?:${DAY}|[\\s,/&|])*`
const WORD_BEFORE_TIME = new RegExp(`${SHORT_WORD}\\s*1?$`)
const WORD_IN_DAYS = new RegExp(`^(?:${PLAIN_DAYS}\\s)?(?:${SHORT_WORD}|[MTWRFSE][lJiIe1][MTWRFSE](?![^\\s,-]))${PLAIN_DAYS}-?\\s*1?$`)
const BAR_AFTER_TIME = new RegExp(`(${CLOCK}(?:\\s*[AaPp]\\.?\\s*[Mm]\\.?)?)(\\s*)([|Il\\]1]\\s+|\\|)(?=[A-Z])`, 'g')
const ROOM_JOINED_TO_TIME = new RegExp(`(${CLOCK}\\s*[AP]M)(?=[A-Z][a-z])`, 'g')
const BAR_BETWEEN_DAYS = new RegExp(`(?<=[A-Za-z])\\s*([/&]?(?:${BAR}|${BULLET})[/&]?|1)\\s*(?=${DAY})`, 'g')

// as many characters as the mark had, so that each word can be found again
const asBar = (mark: string) => ` ${'|'.repeat(mark.length)} `

/** Whether the days of a list are in week order, as they always are. */
function inWeekOrder(list: string): boolean {
  const days = list.match(new RegExp(DAY, 'g'))!.map((d) => (d === 'E' ? 4 : findDays(d)!.days[0]))
  return days.every((d, i) => i === 0 || d > days[i - 1])
}

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3))

/** 2 if `text` has a start and end that a class can have, 1 if it has another time, 0 if none. */
function timeScore(text: string): number {
  const range = findTimeRange(text)
  const start = range?.start ?? findLoneTime(text)?.time ?? ''
  if (start < '07:00') return range ? 1 : 0
  return range && minutes(range.end) - minutes(start) <= 300 ? 2 : 1
}

// stands before letters that lie on the last word: they were read twice, and no list goes on there
const SECOND_READING = '\ue001 '

/** Where the text shows printed bars. */
type Bars = { betweenDays: boolean; beforeTime: boolean; afterTime: boolean }
const NO_BARS: Bars = { betweenDays: false, beforeTime: false, afterTime: false }

// `maybeDays` are the days of the text if a short word in it is no name
type Separated = Bars & { maybeDays: string; text: string; unsure: boolean }

function separate(text: string, page = NO_BARS): Separated {
  let maybeDays = ''
  let betweenDays = false
  let beforeTime = false
  let afterTime = false
  let unsure = false
  const separated = text
    .replace(SPLIT_TEN, '10')
    .replace(DAYS_BEFORE_TIME, (match, list: string, last = '', one = '', at: number, whole: string) => {
      if (NAME_AND_BAR.test(match)) return match
      const ordered = inWeekOrder(list)
      const atEnd = WORD_BEFORE_TIME.test(match)
      const asName = atEnd ? !page.beforeTime : !page.betweenDays && WORD_IN_DAYS.test(match)
      if (asName && atEnd) return match
      if (asName && ordered) maybeDays = list
      const hasBars = ordered && !asName
      betweenDays ||= hasBars && list.search(BAR_BETWEEN_DAYS) > 0
      const days = hasBars ? list.replace(BAR_BETWEEN_DAYS, (gap, read: string) => (/^\s\|\s$/.test(gap) ? gap : asBar(read))) : list
      const time = whole.slice(at + match.length)
      if (last ? !new RegExp(BAR).test(last) : !one) return `${days}${/[.,]/.test(last) ? '' : ' '}${last.replace('e', '•')} ${one}`
      // a 1 stuck to the hour is only a bar if the time makes sense without it: `W17:10 PM` is `W | 7:10 PM`
      const stuck = !last && one === '1'
      const without = timeScore(last ? one + time : time)
      const joined = timeScore(`${last}${one.trim()}${time}`)
      const either = stuck && without === 2 && joined === 2
      unsure ||= either && (page.beforeTime || !/\s1$/.test(match))
      const isBar = either ? page.beforeTime : stuck ? without > joined : without >= joined
      beforeTime ||= isBar
      if (!isBar) return `${days} ${last}${one.trim()}`
      return last ? `${days}${asBar(last)}${one}` : `${days} | `
    })
    .replace(BAR_AFTER_TIME, (match, time: string, gap: string, read: string) => {
      // apart from the time, a 1 or an I can also begin the room, as in `1 Main St`
      const isBar = gap === '' || /[|\]]/.test(read)
      afterTime ||= isBar
      if (!isBar && !beforeTime && !page.beforeTime && !page.afterTime) return match
      unsure ||= !isBar && read.startsWith('1')
      return `${time} | `
    })
    .replace(ROOM_JOINED_TO_TIME, '$1 ')
    .replaceAll(SECOND_READING, '')
  return { text: separated, maybeDays, betweenDays, beforeTime, afterTime, unsure }
}

const IN_NAME = '\u00a0'
const WIDE_GAP = '\ue000 '
const INITIALS = /(?<![,/&]\s?)(?<![A-Za-z0-9.\u00a0])(?:(?:[A-Z]|F[Rr])\.\s)+[A-Z][A-Za-z]+/g

const RANGE_OF_DAYS = /-|\b(?:to|thru|through)\b/i
// the E that a phone's reader can take for the F of a list
const LOST_FRIDAY = /^\s?[,/&]\s?E(?![A-Za-z0-9])/

/** The text of a line with each name and list of days as one word, if its words are close together: `SU, T.`, `M, W`. */
function inWords(line: VisualLine): string {
  const text = line.tokens.map((t, i) => {
    const last = line.tokens[i - 1] ?? t
    if (i > 0 && t.right <= last.right && /^[A-Za-z]+$/.test(last.text + t.text)) return SECOND_READING + t.text
    const gap = i === 0 ? 0 : t.left - last.right
    return gap < -0.2 * line.height || gap > 0.7 * line.height ? WIDE_GAP + t.text : t.text
  })
  const join = (name: string) => name.replaceAll(' ', IN_NAME)
  const named = changeNames(text.join(' '), join).replace(INITIALS, join)
  const lists = findDayLists(named).filter((l) => l.certainty !== 'guessed' || RANGE_OF_DAYS.test(named.slice(l.from, l.to)))
  return lists
    .reduce((s, { from, to }) => {
      const end = to + (LOST_FRIDAY.exec(s.slice(to))?.[0].length ?? 0)
      return s.slice(0, from) + join(s.slice(from, end)) + s.slice(end)
    }, named)
    .replaceAll(WIDE_GAP, '')
}

/** The words of `text`, which has the characters of `tokens` in the same order, each word over its characters. */
function wordsOver(text: string, tokens: Token[], unsure: boolean): Token[] {
  const chars = tokens.flatMap((t) => t.text.split('').map((_, i) => [t, i] as const))
  const edge = (t: Token, i: number) => t.left + (t.width * i) / t.text.length
  let at = 0
  return text
    .split(' ')
    .filter(Boolean)
    .map((word) => {
      const own = chars.slice(at, (at += word.replaceAll(IN_NAME, '').length))
      const [first, i] = own[0]
      const [last, j] = own[own.length - 1]
      const box = new Box(edge(first, i), Math.min(first.top, last.top), edge(last, j + 1), Math.max(first.bottom, last.bottom))
      return new Token(word.replaceAll(IN_NAME, ' '), box, unsure ? 0 : Math.min(...own.map(([t]) => t.confidence)))
    })
}

const withText = (line: VisualLine, text: string, unsure = false) => (text === line.text ? line : new VisualLine(wordsOver(text, line.tokens, unsure)))

/** The lines with each name and list of days as one word. */
export const inWholeNames = (lines: VisualLine[]) => lines.map((line) => withText(line, inWords(line).replaceAll(SECOND_READING, '')))

/**
 * The lines with the days, the time, the room and the marks between them as words of their own. A reader often joins
 * them, and it reads a printed bar as a letter or a 1: `MWI9:20 AM` is `MW | 9:20 AM`.
 */
export function withSeparators(lines: VisualLine[]): VisualLine[] {
  const texts = lines.map(inWords)
  const alone = texts.map((text) => separate(text))
  const maybeDays = new Set(alone.map((l) => l.maybeDays).filter(Boolean))
  const page = {
    // one `MIT` can be a name, but `MIW` and `TIR` on one page are days
    betweenDays: maybeDays.size > 1 || alone.some((l) => l.betweenDays),
    beforeTime: alone.some((l) => l.beforeTime),
    afterTime: alone.some((l) => l.afterTime),
  }
  return lines.map((line, i) => {
    const { text, unsure } = separate(texts[i], page)
    return withText(line, text, unsure)
  })
}
