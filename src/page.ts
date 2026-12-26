// The page around a frame's own HTML. The server sends it, and a canvas in a file makes it for itself.
const CDN = 'https://cdn.jsdelivr.net https://unpkg.com https://cdnjs.cloudflare.com https://esm.sh'

/** Frames run agent-written code, so they get almost no network. */
export const FRAME_CSP = `default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' ${CDN}; style-src 'unsafe-inline' https:; font-src https: data:; img-src https: data: blob:; media-src https: data: blob:; connect-src ${CDN}; worker-src blob:`

type Parts = { design: string; css: string; js: string; began?: unknown; head?: string }
/** design.css goes first so its @import lines are valid. began: its values, so it opens as it was left. */
export const page = (html: string, { design, css, js, began, head = '' }: Parts) =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8">${head}<style>${design.replace(/<\/style/gi, '')}</style><style>@layer base{${css}}</style>${began === undefined ? '' : `<script>window.skBegan=${JSON.stringify(began).replace(/</g, '\\u003c')}</script>`}<script>${js}</script></head><body>${html}</body></html>`
