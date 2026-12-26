// The few things the page may ask of the desktop app. Nothing else reaches it.
const { contextBridge, ipcRenderer } = require('electron')
if (location.origin === process.argv.find((a) => a.startsWith('--skitter='))?.slice(10))
  contextBridge.exposeInMainWorld('skitterApp', {
    news: () => ipcRenderer.invoke('news'),
    onNews: (f) => { const on = (_, n) => f(n); ipcRenderer.on('news', on); return () => ipcRenderer.off('news', on) },
    update: () => ipcRenderer.send('update'),
    menu: (x, y) => ipcRenderer.send('menu', x, y),
    snap: (r) => ipcRenderer.invoke('snap', r),
    dark: (on) => ipcRenderer.send('dark', on),
    mac: process.platform === 'darwin',
  })
