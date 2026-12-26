// What a name becomes where it has to be an id, a folder or a file. One rule for the app, the server and agents, in every alphabet.

/** What cannot be seen, and marks with no letter to sit on. */
const UNSEEN = String.raw`\p{Default_Ignorable_Code_Point}|\p{Me}|(?<![\p{L}\p{N}]\p{M}*)\p{M}`
// Latin accents and capitals left after NFKD break a word apart, as they always have, so names made before stay the same.
const DROPPED = new RegExp(`${UNSEEN}|(?<=\\p{Script=Latin}\\p{M}*)\\p{M}`, 'gu')

const bytes = (s: string) => new TextEncoder().encode(s).length

/** At most so many characters and bytes, never parting a letter from its marks. */
export function cut(s: string, most: number, room: number) {
  const all = [...s]
  let [n, size] = [0, 0]
  while (n < all.length && n < most && (size += bytes(all[n])) <= room) n++
  if (n < all.length) while (n && /\p{M}/u.test(all[n])) n--
  return all.slice(0, n).join('')
}

const words = (s: string) =>
  s.toLowerCase()
    // C, C++ and C# are three things.
    .replace(/(?<=\p{L})(\+\+|#)(?![\p{L}\p{N}+#])/gu, (m) => (m === '#' ? ' sharp' : ' plus plus'))
    .normalize('NFKD').replace(/[\p{Lu}\u02b0-\u02ff]/gu, ' ').replace(DROPPED, ' ').normalize('NFC')
    // Thai and Lao write one vowel that NFKD takes apart and NFC does not put back.
    .replace(/\u0e4d\u0e32/g, '\u0e33').replace(/\u0ecd\u0eb2/g, '\u0eb3')
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, '-').replace(/^-+|-+$/g, '')

/** A canvas, project or item name. Empty when there is no letter or number in it. */
export const slug = (s: string) => cut(words(s), 40, 100) // 100 bytes leaves room for endings and for two names in the trash

/** The id a name becomes. A name of only symbols gets one made from them, the same every time. */
export function idOf(s: string) {
  const seen = s.replace(/\p{Default_Ignorable_Code_Point}/gu, '').trim()
  return slug(s) || (seen && `sym-${([...seen].reduce((h, c) => Math.imul(h ^ c.codePointAt(0)!, 16777619), 2166136261) >>> 0).toString(36)}`)
}

/** Windows keeps these names for itself, with any ending. */
export const apart = (s: string) => s.replace(/^(con|prn|aux|nul|com\d|lpt\d)$/i, '$1-1')

/** The name of an uploaded file, without its ending. Capitals and underscores stay. */
export const fileBase = (s: string) =>
  apart(cut(s.normalize('NFC').replace(new RegExp(UNSEEN, 'gu'), ' ').replace(/[^\p{L}\p{N}\p{M}_-]+/gu, '-').replace(/^-+|-+$/g, ''), 60, 120))

const NAME = /^(?!.*\p{Default_Ignorable_Code_Point})[\p{L}\p{N}][\p{L}\p{N}\p{M}-]{0,60}$/u
/** A version of a canvas is called after it: login~2. No canvas can have that name itself. */
export const versionOf = (canvas: string) => { const m = canvas.match(/^([^~]+)~([1-9]\d{0,3})$/); return m && SLUG.test(m[1]) ? { base: m[1], n: m[2] } : null }
export const baseOf = (canvas: string) => canvas.split('~')[0]
/** What may be a folder or an id. It guards paths, and two names must never differ only in capitals. */
export const SLUG = { test: (s: string) => NAME.test(s) && s === s.toLowerCase() && bytes(s) <= 120 }
