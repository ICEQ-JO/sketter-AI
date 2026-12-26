// A button with a small panel above everything, which gives the focus back when it closes.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

export function Pop({ button, label, title, className = '', role = 'menu', children }: { button: ReactNode; label: string; title?: string; className?: string; role?: 'menu' | 'dialog'; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false)
  const at = useRef<HTMLButtonElement>(null)
  const pop = useRef<HTMLDivElement>(null)
  const close = (back = true) => (setOpen(false), back && at.current?.focus())
  useLayoutEffect(() => {
    if (!open) return
    const el = pop.current!
    el.showPopover()
    const r = at.current!.getBoundingClientRect()
    const up = r.top > innerHeight - r.bottom
    el.style.left = `${Math.max(8, Math.min(r.left, innerWidth - el.offsetWidth - 8))}px`
    el.style.top = up ? 'auto' : `${r.bottom + 6}px`
    el.style.bottom = up ? `${innerHeight - r.top + 6}px` : 'auto'
    el.querySelector<HTMLElement>('button')?.focus()
  }, [open])
  useEffect(() => {
    if (!open) return
    const out = (e: Event) => pop.current?.contains(e.target as Node) || at.current?.contains(e.target as Node) || setOpen(false)
    addEventListener('pointerdown', out, true)
    addEventListener('wheel', out, true)
    return () => (removeEventListener('pointerdown', out, true), removeEventListener('wheel', out, true))
  }, [open])
  const keys = (e: React.KeyboardEvent) => {
    if (!open) return
    e.stopPropagation()
    if (e.key === 'Escape') e.preventDefault(), close()
    if (e.key === 'Tab') close()
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    e.preventDefault()
    const all = [...pop.current!.querySelectorAll('button')]
    all[(all.indexOf(document.activeElement as HTMLButtonElement) + step + all.length) % all.length]?.focus()
  }
  return (
    <span className="pop" onKeyDown={keys}>
      <button type="button" ref={at} className={className} aria-haspopup={role} aria-expanded={open} aria-label={label} title={title ?? label} onClick={() => setOpen(!open)}>{button}</button>
      {open && <div className="popover chat-pop" popover="manual" ref={pop} role={role} aria-label={label}>{children(() => close())}</div>}
    </span>
  )
}
