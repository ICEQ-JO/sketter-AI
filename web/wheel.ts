// A mouse wheel jumps in steps. A touchpad already moves smoothly, and the system lets it glide.
import type { Camera } from './camera.ts'

const KEY = 'skitter-wheel'
/** What a mouse wheel does by itself: move the canvas, or zoom. */
export const wheelZooms = () => localStorage.getItem(KEY) === 'zoom'
export const setWheelZooms = (on: boolean) => localStorage.setItem(KEY, on ? 'zoom' : 'move')

type Turn = Pick<WheelEvent, 'deltaX' | 'deltaY' | 'deltaMode' | 'timeStamp'> & { wheelDeltaX?: number; wheelDeltaY?: number }

/** Tells a mouse wheel from a touchpad. A wheel turns in whole notches of 120, along one line. */
export function teller() {
  let [last, mouse] = [-Infinity, false]
  return (e: Turn) => {
    const [x, y] = [e.wheelDeltaX ?? 0, e.wheelDeltaY ?? 0]
    const notch = e.deltaMode === 1 || (!!(x || y) && !(x && y) && x % 120 === 0 && y % 120 === 0 && Math.abs(e.deltaX) + Math.abs(e.deltaY) >= 30)
    // One swipe is one device. A fast swipe can pass through a whole notch by chance.
    if (e.timeStamp - last > 180) mouse = notch
    else if (!notch) mouse = false
    last = e.timeStamp
    return mouse
  }
}

const clamp = (n: number, most: number) => Math.max(-most, Math.min(most, n))

export function wheelTo(cam: Camera) {
  const isMouse = teller()
  return (e: WheelEvent) => {
    const px = e.deltaMode === 1 ? 36 : 1
    const [x, y] = [e.deltaX * px, e.deltaY * px]
    const mouse = isMouse(e)
    const zoom = e.ctrlKey || e.metaKey || (mouse && wheelZooms() && !e.shiftKey)
    // One notch is a fifth closer. Pinching follows the fingers.
    if (zoom && mouse) return cam.glide({ z: -clamp(y / 100, 3) * 0.18, px: e.clientX, py: e.clientY }, 60)
    if (zoom) return cam.zoomAt(e.clientX, e.clientY, Math.exp(-clamp(y, 60) * 0.01))
    const by = e.shiftKey && !x ? { x: -y, y: 0 } : { x: -x, y: -y }
    if (mouse) cam.glide(by, 60)
    else cam.pan(by.x, by.y)
  }
}
