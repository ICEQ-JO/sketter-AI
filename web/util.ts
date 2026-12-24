export const SHOT = new URLSearchParams(location.search).get('shot')
/** The address of an uploaded file. */
export const fileUrl = (w: { project: string }, src: string) => (/^https?:/.test(src) ? src : `/files/${w.project}/${encodeURIComponent(src)}`)
export const pretty = (s: string) => s.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase()).replace(/\b(ai|api|dns|ui|ux|css|html|mcp|sql|http)\b/gi, (w) => w.toUpperCase())
export const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)
export type Say = (text: string, action?: { name: string; run: () => void }) => void
export const flipTheme = () => {
  const d = document.documentElement
  const dark = d.dataset.theme ? d.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches
  localStorage.setItem('skitter-theme', (d.dataset.theme = dark ? 'light' : 'dark'))
}
export const ago = (t: number) => {
  const m = Math.round((Date.now() - t) / 60000)
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 86400000)
  const f = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
  return m < 1 ? 'Just now' : m < 60 ? f.format(-m, 'minute') : m < 720 || !days ? f.format(-Math.round(m / 60), 'hour') : days < 30 ? f.format(-days, 'day') : new Date(t).toLocaleDateString()
}
document.documentElement.dataset.theme = localStorage.getItem('skitter-theme') ?? ''

/** Whether going back would stay inside Skitter. */
let moves = 0
export const moved = () => void moves++
export const cameFrom = () => moves > 0

export const MAC = /Mac|iPhone|iPad/.test(navigator.userAgent)
export const keys = (s: string) => (MAC ? s.replace('Ctrl ', '⌘') : s)
