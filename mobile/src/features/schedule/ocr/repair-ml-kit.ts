import type { TextReading } from '../../../../modules/text-recognition';

export function repairMlKit(reply: TextReading): TextReading {
  const lines = reply.lines.map((line) => {
    // ML Kit may return the days and time as separate cells, in column order.
    const guessFriday = /^M?WE\s+\d{1,2}:\d{2}/.test(line.text) ||
      (/^M?WE$/.test(line.text) && reply.lines.some((time) =>
        time.x >= line.x + line.w && Math.abs(time.y + time.h / 2 - line.y - line.h / 2) < line.h / 2 &&
        /^\d{1,2}:\d{2}/.test(time.text),
      ));
    const joined = /^([MWF])(?=\d{1,2}:\d{2})/;
    const text = (guessFriday ? line.text.replace(/^M?WE/, (days) => days.slice(0, -1) + 'F') : line.text)
      .replace(joined, '$1 ')
      .replace(/(\d{1,2}:[0-5]0)O(?=[AP]M\b)/g, '$1')
      .replace(/^([A-Z]{2,6} \d{1,2})O(?=[A-Z]$)/, (_, prefix) => prefix + '0');
    if (text === line.text) return line;

    const words = [...line.words];
    const first = words[0];
    if (first && joined.test(first.text)) {
      const w = first.w / first.text.length;
      words.splice(0, 1, { ...first, w }, { ...first, x: first.x + w, w: first.w - w });
    }
    const tokens = text.split(/\s+/);
    return {
      ...line,
      text,
      confidence: guessFriday ? 0 : line.confidence,
      words: words.map((word, i) => ({ ...word, text: tokens[i] ?? word.text })),
    };
  });
  return { ...reply, lines };
}
