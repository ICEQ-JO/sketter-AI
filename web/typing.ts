import { useLayoutEffect, useRef } from 'react'

/** A field someone types in. It keeps what it started with, so a change from elsewhere cannot replace their words, and hands theirs over however the typing ends. */
export function useTyping<T extends HTMLElement>(text: string, editing: boolean, done: (typed: string | null, was: string) => void) {
  const ref = useRef<T>(null)
  const held = useRef(text)
  if (!editing) held.current = text
  const end = useRef(done)
  end.current = done
  useLayoutEffect(() => {
    if (!editing) return
    const el = ref.current!
    el.focus()
    getSelection()?.selectAllChildren(el)
    const read = () => el.innerText.replace(/\n$/, '').trim()
    const was = held.current
    const began = read()
    let now = began
    let over = false
    const input = () => void (now = read())
    // null: they changed nothing, so whatever is there by now stays.
    const finish = () => {
      if (over) return
      over = true
      end.current(now === began ? null : now, was)
    }
    const blur = () => (el.isConnected && input(), finish())
    el.addEventListener('input', input)
    el.addEventListener('blur', blur)
    // Not every end takes the focus away first: the thing can be deleted, or the canvas left.
    return () => {
      el.removeEventListener('input', input)
      el.removeEventListener('blur', blur)
      if (now !== began) finish()
    }
  }, [editing])
  return { ref, text: held.current, key: editing ? 'typing' : `=${text}` }
}
