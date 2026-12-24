const TAB = 'skitter-tab-'
const MANY = 4

/** A live line to a canvas. A browser allows six to one address, so with many tabs open, those out of sight let go until they are looked at. */
export function listen(url: string, hear: (es: EventSource) => void, rest: () => void) {
  let es: EventSource | null = null
  let over = false
  let release = () => {}
  const open = () => void (es || hear((es = new EventSource(url))))
  // The desktop app has one window and no such limit to worry about.
  const locks = customElements.get('webview') ? undefined : navigator.locks
  if (!locks) return open(), () => es?.close()
  // Each tab holds a lock, so the others can count it for as long as it lives.
  const tabs = new BroadcastChannel('skitter-tabs')
  const check = async () => {
    const many = document.hidden && (await locks.query()).held!.filter((l) => l.name!.startsWith(TAB)).length > MANY
    if (over) return
    if (!many || !document.hidden) open()
    else if (es) es.close(), (es = null), rest()
  }
  void locks.request(TAB + Math.random().toString(36).slice(2), () => new Promise<void>((done) => {
    if (over) return done()
    release = done
    tabs.postMessage('here')
    void check()
  }))
  tabs.onmessage = () => void check()
  addEventListener('visibilitychange', check)
  return () => {
    over = true
    es?.close()
    release()
    tabs.close()
    removeEventListener('visibilitychange', check)
  }
}
