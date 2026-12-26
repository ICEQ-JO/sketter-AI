# How Skitter works

```mermaid
flowchart LR
  person([You]) --> page[Page, web/]
  chat[Agent in the chat] --> mcp
  outside[Claude Code, Codex, Cursor...] --> mcp[MCP server, src/mcp.ts]
  page <--> server[Server, src/server.ts]
  mcp --> server
  server --> board[Open canvas, src/store.ts]
  board --> files[(Plain files)]
```

One small server runs on your computer. The page and every agent talk to it, so they always see the same canvas. There is no database and no server of ours.

## One change, start to end

1. A person drags a box. The page sends an **op**, such as `{ op: 'set', id, props }`, to `/api/ops`.
2. `Board.apply` in `src/store.ts` checks the whole list of ops and applies all of it or none of it.
3. It writes the changed files, adds an entry to the log and raises the revision number.
4. Every open page hears about it through `/api/events` (`web/updates.ts`) and redraws.
5. The next time an agent reads or edits, the reply starts with what changed since it last looked.

An agent's edit takes the same road. `src/agent.ts` turns its request into ops first. If the person changed something the agent has not seen, the agent's edit to it is refused and it is told why. That rule keeps an agent from undoing someone's work.

In the chat, Claude Code also sends the words of a request while it is still writing them. `src/draft.ts` reads the unfinished part, and the page shows it as a sketch. A sketch is never saved, sits in the same sandbox as any frame, and its script tags do not run. It goes away when the real thing arrives.

On a canvas with more than 200 things, `web/cull.ts` hides the shapes, notes and arrows that are out of sight. Frames are never hidden, because their scripts go on.

## What is on disk

| File | Holds |
|---|---|
| `project/canvas/canvas.json` | Items and arrows |
| `project/canvas/<id>.html` | One file for each frame |
| `project/canvas/values.json` | What people set in frames, and the values frames send |
| `project/canvas/.local.json` | The log and chats. Private to this computer, and ignored by git |
| `project/canvas/.chat/` | Pictures given to the agent, and how the canvas was at the last messages. Private too |
| `project/canvas/.versions/2/` | A copy of the canvas to try something else in, with the same files inside. Written `project/canvas~2` ([decision 11](decisions/0011-versions-are-copies.md)) |
| `project/design.css`, `project/notes.md`, `project/assets/` | The look, the memory, added files |

`upgrade` in `src/store.ts` opens canvases made by older versions. Undo history lives in memory only.

## Values along the arrows

1. A person moves a slider in a frame. `src/frame.js` runs the frame's `live()` function and posts its values to the page.
2. `web/live.ts` checks them with `clean` from `src/live.ts` and follows the arrows to the next frames, in the page, without asking the server.
3. A moment later it saves them through `/api/live`. Other open pages hear about it, and so does the next agent that reads.

They are kept apart from `canvas.json`, and are not steps to undo.

## Keeping it safe

- The server listens on `127.0.0.1` and turns away requests from other hosts and other sites' pages.
- A frame is served with its own content policy and a sandbox without `allow-same-origin`. It cannot reach the app, your files or the network beyond a short list of script hosts.
- No other site can put the app or its frames in a page of its own, or load your canvases and files from its pages.
- A frame's script can send any message by itself. So its links count only right after a real click or key press in a frame you are using or presenting, its text only while you edit it, and a new note only after you say yes.
- In the desktop app a website on the canvas is a `<webview>`: its own page with its own storage, no preload and no Node. It cannot reach your computer or local network. Only the app's own page can open one, so frames cannot (`websites` in `desktop/main.js`).
- Previews of web links refuse addresses on your computer or local network (`src/links.ts`).
- Agents started by the chat get Skitter's tools and web search, and nothing else (`src/brains.ts`). They stay open between messages, with the same limits ([decision 10](decisions/0010-chat-stays-open.md)).
- Several agents answering side by side can add things, but only change what they made themselves (`Board.fence`). An agent in a version cannot reach the original by its old name (`homeOf` in `src/chat.ts`).

## Keeping it light for agents

- `read` gives a short map first. The agent then asks for one section or a few items.
- `diagram` takes a few lines of text. `src/diagram.ts` works out sizes and places, so the agent never writes coordinates.
- `edit` finds and replaces, so a frame is never sent twice.
- The instructions in `src/guide.ts` stay under 3,700 characters, so the next feature fits: some agents cut them at 4,096. A test checks. What is only needed to call one tool is said in that tool, in `src/mcp.ts`.
- Claude Code reads the instructions at once and a tool's description only before its first use. OpenCode and the chat with Claude Code read everything at once. Codex repeats the instructions in front of every tool, so a shorter guide counts seven times there.

## The desktop app

`desktop/main.js` is Electron. It runs the same server in its own process and opens the same page. `desktop/stage.mjs` gathers what goes inside, `desktop/smoke.mjs` uses the finished app like a person and an agent would, and `electron-updater` looks for new releases.

## The website

`site/` is one page on its own. It uses the app's real drawing and diagram code, so what you try there is what you get.
