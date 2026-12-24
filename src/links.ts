import dns from 'node:dns/promises'
import net from 'node:net'
import type { Item, Meta } from './types.ts'

/** How big a website is when it shows as itself, and as a card. */
export const PAGE = { w: 1200, h: 760 }
export const CARD = { w: 420, h: 330 }

type Found = Partial<Item> & { type: Item['type']; src: string }

/** Turn a pasted link (or embed code) into something the canvas can show. */
export function recognise(input: string): Found | null {
  const code = input.match(/<iframe[^>]+src=["']([^"']+)/i)
  const raw = (code ? code[1] : input).trim().replace(/&amp;/g, '&')
  let u: URL
  try {
    u = new URL(/^https?:\/\//i.test(raw) ? raw : /^[\w-]+(\.[\w-]+)+(\/|$)/.test(raw) ? `https://${raw}` : 'nope')
  } catch {
    return null
  }
  const host = u.hostname.replace(/^(www|m|mobile)\./, '')
  const bits = u.pathname.split('/').filter(Boolean)
  const embed = (src: string, size?: { w: number; h: number }): Found => ({ type: 'embed', src, title: host, ...size })

  if (/^(youtube\.com|youtube-nocookie\.com|youtu\.be|music\.youtube\.com)$/.test(host)) {
    const id = host === 'youtu.be' ? bits[0] : (u.searchParams.get('v') ?? (/^(embed|shorts|live)$/.test(bits[0]) ? bits[1] : undefined))
    if (id && /^[\w-]{6,20}$/.test(id)) {
      const t = u.searchParams.get('t') ?? u.searchParams.get('start')
      const m = t?.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/)
      const start = m ? +(m[1] ?? 0) * 3600 + +(m[2] ?? 0) * 60 + +(m[3] ?? 0) : 0
      return { type: 'youtube', src: `https://www.youtube-nocookie.com/embed/${id}${start ? `?start=${start}` : ''}`, ...(bits[0] === 'shorts' && { w: 450, h: 800 }) }
    }
  }
  if (/^(x\.com|twitter\.com)$/.test(host)) {
    const id = u.pathname.match(/\/status(?:es)?\/(\d+)/)?.[1]
    if (id) return { type: 'x', src: `https://platform.twitter.com/embed/Tweet.html?id=${id}`, auto: true, title: `Post by @${bits[0]}` }
  }
  if (/(^|\.)linkedin\.com$/.test(host)) {
    const urn = decodeURIComponent(u.pathname).match(/urn:li:(activity|share|ugcPost):(\d+)/) ?? u.pathname.match(/-(activity|share|ugcPost)-(\d{15,})/)
    if (urn) return { type: 'linkedin', src: `https://www.linkedin.com/embed/feed/update/urn:li:${urn[1]}:${urn[2]}`, title: 'LinkedIn post' }
    // Profiles and companies block previews. The address still tells us the name.
    if (/^(in|company)$/.test(bits[0]) && bits[1]) {
      const name = decodeURIComponent(bits[1]).replace(/-[\da-f]{6,}$/i, '').split('-').map((w) => w[0]?.toUpperCase() + w.slice(1)).join(' ')
      return { type: 'web', src: u.href, title: name, meta: { title: name, site: 'LinkedIn', description: bits[0] === 'in' ? 'LinkedIn profile' : 'LinkedIn company page' } }
    }
  }
  if (host === 'vimeo.com' && /^\d+$/.test(bits[0] ?? '')) return embed(`https://player.vimeo.com/video/${bits[0]}`, { w: 960, h: 540 })
  if (host === 'loom.com' && bits[1]) return embed(`https://www.loom.com/embed/${bits[1]}`, { w: 960, h: 600 })
  // Only files have an embed. Other Figma pages stay as cards.
  if (host === 'figma.com' && /^(file|design|proto|board|slides|deck)$/.test(bits[0] ?? '')) return embed(`https://embed.figma.com${u.pathname}?embed-host=skitter`, { w: 1000, h: 640 })
  if (host === 'open.spotify.com') return embed(`https://open.spotify.com/embed/${bits.filter((b) => b !== 'embed' && !b.startsWith('intl-')).join('/')}`, { w: 420, h: 352 })
  if (host === 'codepen.io' && bits[2]) return embed(`https://codepen.io/${bits[0]}/embed/${bits[2]}?default-tab=result`, { w: 900, h: 560 })
  if (host === 'docs.google.com' && bits[2]) return embed(`https://docs.google.com/${bits[0]}/d/${bits[2]}/${bits[0] === 'presentation' ? 'embed' : 'preview'}`, bits[0] === 'presentation' ? { w: 960, h: 569 } : { w: 820, h: 900 })
  if (host === 'drive.google.com' && bits[2]) return embed(`https://drive.google.com/file/d/${bits[2]}/preview`)
  if (host === 'tiktok.com' && bits[1] === 'video' && /^\d+$/.test(bits[2] ?? '')) return embed(`https://www.tiktok.com/embed/v2/${bits[2]}`, { w: 340, h: 740 })
  if (host === 'instagram.com' && /^(p|reel|tv)$/.test(bits[0] ?? '') && bits[1]) return embed(`https://www.instagram.com/${bits[0]}/${bits[1]}/embed`, { w: 420, h: 640 })
  if (host === 'reddit.com' && bits[0] === 'r' && bits[2] === 'comments') return embed(`https://embed.reddit.com${u.pathname}`, { w: 640, h: 480 })
  if (host === 'soundcloud.com' && bits.length > 1) return embed(`https://w.soundcloud.com/player/?url=${encodeURIComponent(u.origin + u.pathname)}`, { w: 640, h: 166 })
  if (/^(maps\.google\.[a-z.]+|google\.[a-z.]+)$/.test(host) && (bits[0] === 'maps' || host.startsWith('maps.'))) {
    const place = u.searchParams.get('q') ?? (/^(place|search)$/.test(bits[1] ?? '') ? decodeURIComponent(bits[2] ?? '').replace(/\+/g, ' ') : decodeURIComponent(u.pathname).match(/@(-?[\d.]+,-?[\d.]+)/)?.[1])
    if (place) return embed(`https://maps.google.com/maps?q=${encodeURIComponent(place)}&output=embed`, { w: 800, h: 560 })
  }
  if (/\.pdf$/i.test(u.pathname) || (host === 'arxiv.org' && /^(pdf|abs)$/.test(bits[0] ?? ''))) return { type: 'pdf', src: host === 'arxiv.org' ? `https://arxiv.org/pdf/${bits.slice(1).join('/')}` : u.href, title: bits.at(-1) }
  if (code) return u.protocol === 'https:' ? embed(u.href) : null
  if (/\.(png|jpe?g|gif|webp|avif|svg)$/i.test(u.pathname)) return { type: 'image', src: u.href, title: bits.at(-1) }
  if (/\.(mp4|webm|mov)$/i.test(u.pathname)) return { type: 'video', src: u.href, title: bits.at(-1) }
  return { type: 'web', src: u.href, title: host }
}

const inside = new net.BlockList()
for (const [ip, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]] as const) inside.addSubnet(ip, bits, 'ipv4')
for (const [ip, bits] of [['::', 127], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['64:ff9b::', 96]] as const) inside.addSubnet(ip, bits, 'ipv6')

/** Never this computer or the local network. */
export async function assertPublic(url: string) {
  const u = new URL(url)
  if (!/^https?:$/.test(u.protocol)) throw new Error('not a web address')
  const found = await dns.lookup(u.hostname.replace(/^\[|\]$/g, ''), { all: true })
  if (found.some((a) => inside.check(a.address, a.family === 6 ? 'ipv6' : 'ipv4'))) throw new Error('private address')
}

/** Fetch a public page. */
export async function fetchPublic(url: string, hops = 4): Promise<Response> {
  const u = new URL(url)
  await assertPublic(url)
  const r = await fetch(u, { redirect: 'manual', signal: AbortSignal.timeout(7000), headers: { 'user-agent': 'Mozilla/5.0 (compatible; link preview)', accept: 'text/html,*/*' } })
  const next = r.headers.get('location')
  if (r.status >= 300 && r.status < 400 && next && hops) return fetchPublic(new URL(next, u).href, hops - 1)
  return r
}

export async function preview(url: string): Promise<Meta> {
  try {
    const r = await fetchPublic(url)
    const csp = r.headers.get('content-security-policy') ?? ''
    const frameable = r.ok && !r.headers.get('x-frame-options') && !/frame-ancestors/i.test(csp)
    if (!r.ok || !r.headers.get('content-type')?.includes('html')) return { frameable }
    let html = ''
    const dec = new TextDecoder()
    for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) {
      html += dec.decode(chunk, { stream: true })
      if (html.length > 600_000 || html.includes('</head>')) break
    }
    const clean = (s?: string) => s?.replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&apos;/g, "'").replace(/&amp;/g, '&').trim().slice(0, 300)
    const tags = html.match(/<meta\b[^>]*>/gi) ?? []
    const attr = (t: string, n: string) => t.match(new RegExp(`\\b${n}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i'))?.slice(1).find((x) => x !== undefined)
    const get = (...names: string[]) => {
      for (const n of names) {
        const t = tags.find((x) => (attr(x, 'property') ?? attr(x, 'name'))?.toLowerCase() === n)
        if (t && attr(t, 'content')) return clean(attr(t, 'content'))
      }
    }
    const image = get('og:image', 'twitter:image')
    return {
      title: get('og:title', 'twitter:title') ?? clean(html.match(/<title[^>]*>([^<]*)/i)?.[1]),
      description: get('og:description', 'description', 'twitter:description'),
      image: image && /^https?:/.test(new URL(image, url).protocol) ? new URL(image, url).href : undefined,
      site: get('og:site_name') ?? new URL(url).hostname.replace(/^www\./, ''),
      frameable,
    }
  } catch {
    return {}
  }
}

/** Names for the services that offer one without a key. */
export async function nameOf(found: Found): Promise<string | undefined> {
  if (found.type !== 'youtube') return
  const id = found.src.match(/embed\/([\w-]+)/)?.[1]
  try {
    const r = await fetchPublic(`https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v=${id}`)
    return r.ok ? ((await r.json()) as { title?: string }).title : undefined
  } catch {}
}

const unescape = (s: string) => s.replace(/&#x([\da-f]+);/gi, (_, n) => String.fromCodePoint(Math.min(parseInt(n, 16), 0x10ffff))).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(+n, 0x10ffff))).replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&apos;/g, "'").replace(/&amp;/g, '&')

/** The words of an article as Markdown, without the menus and adverts around them. */
export function article(html: string): string {
  let s = html.replace(/<!--[\s\S]*?-->/g, '').replace(/<(script|style|noscript|template|svg|nav|header|footer|aside|form|button|select|iframe)\b[\s\S]*?<\/\1>/gi, ' ')
  s = s.match(/<article\b[\s\S]*<\/article>/i)?.[0] ?? s.match(/<main\b[\s\S]*<\/main>/i)?.[0] ?? s.match(/<body\b[\s\S]*/i)?.[0] ?? s
  s = s
    .replace(/<pre\b[^>]*>([\s\S]*?)<\/pre>/gi, (_, c) => `\n\n\u0000${Buffer.from(c.replace(/<[^>]+>/g, '')).toString('base64')}\u0000\n\n`)
    .replace(/\s+/g, ' ')
    .replace(/<a\b[^>]*href="(https?:[^"\s)]+)"[^>]*>([^<\]]+)<\/a>/gi, '[$2]($1)')
    .replace(/<h([1-6])\b[^>]*>/gi, (_, n) => `\n\n${'#'.repeat(+n)} `)
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<\/(p|div|h[1-6]|ul|ol|blockquote|section|tr|table)>|<br\s*\/?>/gi, '\n\n')
    .replace(/<\/t[dh]>/gi, ' · ')
    .replace(/<[^>]+>/g, '')
  return unescape(s)
    .split('\n').map((l) => l.trim()).filter((l) => l !== '-' && !/^#+$/.test(l)).join('\n')
    .replace(/\u0000([^\u0000]*)\u0000/g, (_, c) => `\`\`\`\n${unescape(Buffer.from(c, 'base64').toString()).trim()}\n\`\`\``)
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** A public page or file, up to a size. */
export async function download(url: string, limit: number): Promise<{ data: Buffer; type: string }> {
  const r = await fetchPublic(url)
  if (!r.ok) throw new Error(`the site answered ${r.status}`)
  const parts: Uint8Array[] = []
  let size = 0
  for await (const p of r.body as unknown as AsyncIterable<Uint8Array>) {
    size += p.length
    if (size > limit) throw new Error('it is too large')
    parts.push(p)
  }
  return { data: Buffer.concat(parts), type: r.headers.get('content-type') ?? '' }
}
