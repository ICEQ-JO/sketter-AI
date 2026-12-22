// Each project has one design.css. Every frame in the project loads it, so one edit restyles everything.
export const TOKENS = ['bg', 'fg', 'muted', 'line', 'surface', 'accent', 'on-accent', 'display', 'body', 'mono', 'radius']

const make = (note: string, fonts: string, t: Record<string, string>, extra = '') =>
  `/* ${note} */\n${fonts ? `@import url("https://fonts.googleapis.com/css2?${fonts}&display=swap");\n` : ''}:root {\n${Object.entries(t).map(([k, v]) => `  --${k}: ${v};`).join('\n')}\n}\n${extra}`

export const PRESETS: Record<string, string> = {
  Plain: make('Plain: neutral and quiet. A starting point.', 'family=Schibsted+Grotesk:wght@400..800&family=Spline+Sans+Mono:wght@400;500', {
    bg: '#ffffff', fg: '#17191c', muted: '#5f666e', line: '#dfe2e6', surface: '#f4f5f7', accent: '#1f5eff', 'on-accent': '#ffffff',
    display: '"Schibsted Grotesk", sans-serif', body: '"Schibsted Grotesk", sans-serif', mono: '"Spline Sans Mono", monospace', radius: '10px',
  }, 'h1, h2, h3 { font-weight: 700; letter-spacing: -0.025em; }\n'),
  Dither: make('Dither: 1-bit pixel art. Black, white, one hot red. Square corners, dot grids, Bayer dithering, no gradients.', 'family=Jersey+10&family=DM+Mono:wght@400;500', {
    bg: '#000000', fg: '#ffffff', muted: '#a3a3a3', line: '#3a3a3a', surface: '#0c0c0c', accent: '#ff4326', 'on-accent': '#000000',
    display: '"Jersey 10", monospace', body: '"DM Mono", monospace', mono: '"DM Mono", monospace', radius: '0px',
  }, 'h1, h2, h3 { font-weight: 400; line-height: 0.85; }\nbody { background-image: radial-gradient(#2a2a2a 1.5px, transparent 1.6px); background-size: 26px 26px; }\n'),
  Botanical: make('Botanical: pale mint ground, deep green ink, tall soft serif headings, generous space.', 'family=Young+Serif&family=Figtree:wght@400..700&family=Fragment+Mono', {
    bg: '#e6efe9', fg: '#10291f', muted: '#4b6558', line: '#b4c9bd', surface: '#f5faf7', accent: '#e0567a', 'on-accent': '#2a0713',
    display: '"Young Serif", serif', body: '"Figtree", sans-serif', mono: '"Fragment Mono", monospace', radius: '18px',
  }),
  Blueprint: make('Blueprint: engineering drawing. Deep blue sheet, thin pale lines, condensed caps, measured grid.', 'family=Barlow+Condensed:wght@400..700&family=Barlow:wght@400;500;600&family=Martian+Mono:wght@400', {
    bg: '#123a8c', fg: '#f1f6ff', muted: '#b3c8f3', line: '#5c82d1', surface: '#1a469f', accent: '#ffd84a', 'on-accent': '#14285a',
    display: '"Barlow Condensed", sans-serif', body: '"Barlow", sans-serif', mono: '"Martian Mono", monospace', radius: '0px',
  }, 'body { background-image: linear-gradient(#ffffff12 1px, transparent 1px), linear-gradient(90deg, #ffffff12 1px, transparent 1px); background-size: 32px 32px; }\n'),
}
