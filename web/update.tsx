import { useEffect, useState } from 'react'
import { ArrowDownToLine } from 'lucide-react'

export type News = { version: string; by: 'restart' | 'download' } | null
/** Only there inside the desktop app. */
type Shell = { news(): Promise<News>; onNews(f: (n: News) => void): () => void; update(): void }
const app = (window as unknown as { skitterApp?: Shell }).skitterApp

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
