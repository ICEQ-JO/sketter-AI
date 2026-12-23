import { useEffect, useState } from 'react'
import { ArrowDownToLine, Menu } from 'lucide-react'
import { SHOT } from './util.ts'

export type News = { version: string; by: 'restart' | 'download' } | null
/** Only there inside the desktop app. */
type Shell = { news(): Promise<News>; onNews(f: (n: News) => void): () => void; update(): void; menu?(x: number, y: number): void; dark?(on: boolean): void; mac?: boolean }
const app = (window as unknown as { skitterApp?: Shell }).skitterApp

// The app has no title bar, so the page leaves room for the window's buttons and says how dark it is.
if (app?.dark && !SHOT) {
  const d = document.documentElement
  d.dataset.app = ''
  const system = matchMedia('(prefers-color-scheme: dark)')
  const tell = () => app.dark!(d.dataset.theme ? d.dataset.theme === 'dark' : system.matches)
  tell()
  system.addEventListener('change', tell)
  new MutationObserver(tell).observe(d, { attributeFilter: ['data-theme'] })
}

/** What a menu bar would hold, where there is none. Macs have theirs at the top of the screen. */
export function AppMenu() {
  if (!app?.menu || app.mac) return null
  return <button className="icon" title="Menu" aria-label="Menu" aria-haspopup="menu" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); app.menu!(r.left, r.bottom + 4) }}><Menu /></button>
}

/** Shows by itself when a new version is ready. */
export function Update({ short = false }: { short?: boolean }) {
  const [news, setNews] = useState<News>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!app) return
    app.news().then(setNews)
    return app.onNews(setNews)
  }, [])
  if (!news) return null
  const restart = news.by === 'restart'
  return (
    <button className="update" disabled={busy} title={restart ? `Skitter ${news.version} is ready. Your canvases stay as they are.` : `Skitter ${news.version} is out. Opens the download page.`} onClick={() => (app!.update(), restart && setBusy(true))}>
      <ArrowDownToLine /><span>{busy ? 'Restarting' : short ? 'Update' : restart ? 'Restart to update' : `Get version ${news.version}`}</span>
    </button>
  )
}
