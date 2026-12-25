import { execFile } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { fileBase } from './names.ts'
import type { ItemType } from './types.ts'

const run = promisify(execFile)

export const MIME: Record<string, string> = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4',
  '.pdf': 'application/pdf', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8', '.wasm': 'application/wasm',
}

export function typeOf(file: string): ItemType {
  const mime = MIME[path.extname(file).toLowerCase()] ?? ''
  if (mime.startsWith('image/')) return 'image'
  if (mime.startsWith('video/')) return 'video'
  if (mime.startsWith('audio/')) return 'audio'
  if (/\.pdf$/i.test(file)) return 'pdf'
  if (/\.docx$/i.test(file)) return 'docx'
  return 'file'
}

/** What a picture really is, by its first bytes. Only kinds every agent can look at. */
export const pictureType = (d: Buffer) => (d.subarray(1, 4).toString() === 'PNG' ? 'image/png' : d[0] === 0xff && d[1] === 0xd8 ? 'image/jpeg' : d.subarray(8, 12).toString() === 'WEBP' ? 'image/webp' : null)

/** Save into the assets folder under a name that is safe and not taken. */
export function keep(dir: string, name: string, data: Buffer) {
  fs.mkdirSync(dir, { recursive: true })
  const ext = path.extname(name).toLowerCase().replace(/[^.a-z0-9]/g, '').slice(0, 20)
  const base = fileBase(path.basename(name, path.extname(name))) || 'file'
  let file = base + ext
  for (let n = 2; fs.existsSync(path.join(dir, file)); n++) file = `${base}-${n}${ext}`
  fs.writeFileSync(path.join(dir, file), data)
  return file
}

/** Slides, sheets and old Office files become PDF, if LibreOffice is installed. */
export async function toPdf(dir: string, file: string): Promise<string | null> {
  if (!/\.(pptx?|xlsx?|doc|od[tsp]|rtf|key)$/i.test(file)) return null
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'skitter-'))
  try {
    await run('soffice', [`-env:UserInstallation=file://${tmp}/profile`, '--headless', '--convert-to', 'pdf', '--outdir', tmp, path.join(dir, file)], { timeout: 60_000 })
    const out = fs.readdirSync(tmp).find((f) => f.endsWith('.pdf'))
    return out ? keep(dir, out, fs.readFileSync(path.join(tmp, out))) : null
  } catch {
    return null
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}

/** Plain text of a document, so an agent can read it for few tokens. */
export async function textOf(file: string): Promise<string> {
  if (/\.docx$/i.test(file)) return (await (await import('mammoth')).default.extractRawText({ path: file })).value.replace(/\n{3,}/g, '\n\n').trim()
  if (/\.pdf$/i.test(file)) {
    const { getDocument, GlobalWorkerOptions } = await import('pdfjs-dist/legacy/build/pdf.mjs')
    // Inside the desktop app it does not notice it runs in Node, and asks where its worker is.
    if (process.versions.electron) GlobalWorkerOptions.workerSrc = import.meta.resolve('pdfjs-dist/legacy/build/pdf.worker.mjs')
    const task = getDocument({ data: new Uint8Array(fs.readFileSync(file)), useSystemFonts: true, verbosity: 0 })
    const pdf = await task.promise
    const pages: string[] = []
    for (let n = 1; n <= Math.min(pdf.numPages, 100); n++) {
      const { items } = await (await pdf.getPage(n)).getTextContent()
      pages.push(`[page ${n}]\n${items.map((i) => ('str' in i ? i.str + (i.hasEOL ? '\n' : '') : '')).join('')}`)
    }
    await task.destroy()
    return pages.join('\n')
  }
  if (/\.(txt|md|csv|tsv|json|ya?ml|xml|log|[jt]sx?|py|go|rs|java|c|h|cpp|rb|sh|sql|css)$/i.test(file)) return fs.readFileSync(file, 'utf8')
  return ''
}

/** The words inside an uploaded PDF or Word file, read once and kept beside it for search. */
export async function cachedText(dir: string, file: string): Promise<string> {
  if (!/\.(pdf|docx)$/i.test(file)) return ''
  const kept = path.join(dir, '.text', `${path.basename(file)}.txt`)
  if (fs.existsSync(kept)) return fs.readFileSync(kept, 'utf8')
  const text = await textOf(path.join(dir, path.basename(file))).catch(() => '')
  if (fs.existsSync(path.join(dir, path.basename(file)))) {
    fs.mkdirSync(path.dirname(kept), { recursive: true })
    fs.writeFileSync(kept, text)
  }
  return text
}
