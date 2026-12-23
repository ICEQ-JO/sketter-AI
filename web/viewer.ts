// Word files are untrusted, so they render in a sandboxed page with no access to the app.
import { renderAsync } from 'docx-preview'

addEventListener('message', async (e) => {
  if (e.source !== parent || !(e.data?.docx instanceof ArrayBuffer)) return
  try {
    await renderAsync(e.data.docx, document.body, undefined, { inWrapper: true, ignoreLastRenderedPageBreak: false })
    for (const a of document.querySelectorAll('a'))
      if (/^https?:/.test(a.href)) Object.assign(a, { target: '_blank', rel: 'noreferrer' })
      else a.removeAttribute('href')
  } catch {
    document.body.innerHTML = '<p class="bad">This document could not be opened.</p>'
  }
})
parent.postMessage({ sk: 'viewer' }, '*')
