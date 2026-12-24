// The words people see in a frame, apart from its markup and code.
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', mdash: '—', ndash: '–', hellip: '…', rarr: '→', larr: '←', middot: '·', bull: '•', times: '×', copy: '©', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“' }
export const decode = (s: string) => s.replace(/&(#x?)?([\da-z]+);/gi, (m, n, v) => (n ? String.fromCodePoint(parseInt(v, n === '#' ? 10 : 16)) : (NAMED[v] ?? m)))
export const encode = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** Pass each piece of visible text through a function. It answers with new text, or null to leave the piece as it is. */
export const eachText = (html: string, swap: (plain: string) => string | null) =>
  html
    .split(/(<(script|style|sk-flow|sk-chart|title)\b[\s\S]*?<\/\2\s*>|<!--[\s\S]*?-->|<[^>]*>)/i)
    // split() also yields the inner group (the tag name); drop it.
    .filter((_, i) => i % 3 !== 2)
    .map((s, i) => {
      if (i % 2 || !s?.trim()) return s ?? ''
      const next = swap(decode(s).replace(/\r\n/g, '\n'))
      return next === null ? s : encode(next)
    })
    .join('')

/** A frame read as plain words. */
export const wordsOf = (html: string) => decode(html.replace(/<(script|style)\b[\s\S]*?<\/\1>|<[^>]*>/gi, ' '))
