import type { Lives } from './live.ts'

export type By = 'user' | 'agent'

export const TYPES = ['shape', 'ink', 'section', 'html', 'note', 'text', 'image', 'video', 'audio', 'pdf', 'docx', 'file', 'youtube', 'x', 'linkedin', 'embed', 'web', 'mark'] as const
export type ItemType = (typeof TYPES)[number]
/** Drawn over other things, so they never take up space of their own. */
export const loose = (i: { type: ItemType }) => i.type === 'ink' || i.type === 'mark'

export type Meta = { title?: string; description?: string; image?: string; site?: string; frameable?: boolean; live?: boolean; page?: boolean; snap?: string } // page: show the whole page; snap: its picture

export type Item = {
  id: string
  type: ItemType
  title: string
  x: number
  y: number
  w: number
  h: number
  auto?: boolean // height follows the content
  src?: string // web address, or a file in the project's assets folder
  text?: string // notes and text
  meta?: Meta
  // Drawing. Colors are names, so they adapt to light and dark.
  shape?: ShapeKind
  color?: string
  fill?: Fill
  dash?: Dash
  weight?: 1 | 2 | 3
  clean?: boolean // straight lines instead of hand-drawn ones
  font?: Font
  size?: number // text size
  pts?: number[] // pen strokes: x, y, pressure, measured from the item's corner
  group?: string
  card?: boolean // a shape: the first line of text is a name, the rest explains it. Text or a note that is one link: a picture of what it leads to
  // Presenting. Only on what names a stop.
  turn?: number // its place, when people changed the order
  skip?: boolean // left out of the talk, or put in when false
  // Marks: a request the user pinned to something. text says what should change.
  on?: string // the item or arrow it is pinned to
  el?: string // an element inside a frame
  quote?: string // what that element says
}
export const SHAPES = ['rect', 'round', 'ellipse', 'diamond', 'cylinder', 'hexagon', 'triangle', 'cloud', 'person'] as const
export type ShapeKind = (typeof SHAPES)[number]
export const COLORS = ['ink', 'gray', 'red', 'orange', 'yellow', 'green', 'teal', 'blue', 'violet', 'pink'] as const
export const FILLS = ['none', 'tint', 'hatch', 'dither', 'solid'] as const
export type Fill = (typeof FILLS)[number]
export type Dash = 'solid' | 'dashed' | 'dotted'
export type Font = 'hand' | 'clean' | 'mono' | 'pixel'

export type Side = 'top' | 'right' | 'bottom' | 'left'
/** An end is tied to an item, or sits at a free point. */
export type End = string | { x: number; y: number }
export type Tip = 'none' | 'arrow' | 'dot'
export type ArrowStyle = { label?: string; line?: 'curve' | 'straight' | 'elbow'; start?: Tip; end?: Tip; color?: string; dash?: Dash; weight?: 1 | 2 | 3; clean?: boolean; fromSide?: Side; toSide?: Side }
export type Arrow = ArrowStyle & { id: string; from: End; to: End }
export type Doc = { items: Item[]; arrows: Arrow[] }

/** who tells agents apart, so each hears about what the others did. */
export type Entry = { rev: number; by: By; who?: string; id: string; text: string; content?: boolean; at: number }

export type Tokens = { fresh: number; cached: number; out: number }
/** ids: what it was about on the canvas, so people can go there. */
export type Step = { name: string; detail: string; ids?: string[] }
/** What a person sends. pics are files in the canvas's .chat folder. */
export type Said = { text: string; about?: string[]; marks?: { id: string; text: string; on?: string }[]; pics?: string[]; pick?: string }
/** One of several agents that each drew their own answer. ids: what it drew, name: how it differs, in its own words. */
export type Way = { chat: string; name?: string; busy?: boolean; status?: string; error?: string; ids: string[] }
export type Msg = Said & {
  id: string; role: By; at?: number
  steered?: boolean // said while the agent was working, and heard in the middle of it
  steps?: Step[]; error?: boolean; stopped?: boolean; secs?: number; tokens?: Tokens
  made?: { id: string; name: string }[]
  undo?: boolean // what it did to the canvas can be taken back
  ways?: Way[] // drawn side by side, to keep one of
  kept?: string // the way that was kept, by its chat
  back?: boolean // the ways that went can still be brought back
  brain?: Brain; model?: string; effort?: Effort
  point?: string // the agent's own name for this place in the conversation, to fork from
}
export type Brain = 'claude' | 'codex' | 'opencode'
/** off: it does not work in the chat. usual: what the agent uses when none is picked. */
export type Model = { id: string; name: string; from?: string; free?: boolean; off?: boolean; usual?: boolean }
export const EFFORTS = ['low', 'medium', 'high'] as const
export type Effort = (typeof EFFORTS)[number]
/** The session belongs to the agent that made it. */
export type Chat = {
  id: string; title: string; msgs: Msg[]; at?: number
  brain?: Brain; model?: string; effort?: Effort
  session?: string; spent?: Tokens
  full?: number // how much of the agent's memory is used, 0 to 1
  busy?: boolean; status?: string
  queue?: (Said & { id: string })[] // sent while it was working, waiting for their turn
  held?: boolean // the queue waits for the person, because a turn was stopped or failed
  from?: { chat: string; msg: string } // copied from that thread: the last message they share
  unnamed?: boolean // takes its name from the next thing that is said
  fork?: { session: string; after?: string; before?: string } // the agent has not made its own copy yet
  way?: { in: string; n: number; of: number } // works for one message in that thread, and is never shown as a thread
}

/** A copy of a canvas to try something else in, with the conversation that goes with it. */
export type Version = { canvas: string; name: string; busy: boolean; waits?: boolean }
/** v maps a frame id to a version, so the browser knows when to reload it. */
export type State = { project: string; canvas: string; rev: number; doc: Doc; v: Record<string, string>; design: string; notes: string; canUndo: boolean; canRedo: boolean; log: Entry[]; chats: Chat[]; versions: Version[]; before?: Version }
/** What an agent is writing, before it is finished. html has only what can be shown already, code names the frames whose script is being written. */
export type Draft = { chat: string; items: Item[]; arrows: Arrow[]; html: Record<string, string>; code?: string[] }
/** from: the page that sent the values, so it does not hear itself. */
export type Push = { state: State; by: By; touched: string[] } | { chat: Chat } | { lives: Lives; from: string } | { draft: Draft }

export type Op =
  | { op: 'add'; item: Partial<Item> & { type: ItemType }; html?: string; near?: string; free?: boolean }
  | { op: 'set'; id: string; props: Partial<Omit<Item, 'id' | 'type'>> }
  | { op: 'html'; id: string; html: string }
  | { op: 'replace'; id: string; find: string; replace: string; nth?: number }
  | { op: 'del'; ids: string[] }
  | { op: 'arrow'; arrow: ArrowStyle & { id?: string; from: End; to: End } }
  | { op: 'set-arrow'; id: string; props: ArrowStyle & { from?: End; to?: End } }
  | { op: 'arrange'; ids: string[]; as: Arrange }
  | { op: 'order'; ids: string[]; to: 'front' | 'back' }
  | { op: 'design'; css: string }

export const ARRANGE = ['row', 'column', 'grid', 'flow-right', 'flow-down'] as const
export type Arrange = (typeof ARRANGE)[number]

export type Mini = { t: ItemType; x: number; y: number; w: number; h: number; c?: string; f?: Fill; id?: string; v?: string; src?: string; s?: string; p?: string } // s: its name; p: the picture of a page
export type Look = { bg: string; fg: string; accent: string }
/** A canvas in small: what the home page and link cards draw. */
export type Sketch = Tree[number]['canvases'][number] & { project: string; look: Look }
/** ordered: people put its canvases in an order, like chapters. news: when an agent last changed it. */
export type Tree = { project: string; look: Look; ordered?: boolean; canvases: { name: string; at: number; news: number; count: number; mini: Mini[]; lines: number[][]; parts: { id: string; name: string; x: number; y: number; w: number; h: number }[]; last: string; busy: boolean; marks: number; broken?: string }[] }[] // broken: why it cannot be opened
