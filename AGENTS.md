# For agents working on Skitter's code

To *use* Skitter from your agent, read [connect.md](connect.md) instead.

Skitter is an infinite canvas shared by people and AI agents. A local Node server keeps canvases as plain files, a React page shows them, an MCP server lets agents work on them, and Electron wraps it all as a desktop app.

## Commands

| | |
|---|---|
| `npm install`, `npm start` | Build and open at localhost:4747. `SKITTER_PORT` and `SKITTER_DIR` pick another port and folder |
| `npm run serve` and `npm run dev` | The server and a live page, for work on the look |
| `npm run check`, `npm test` | Types and tests. Run both before you finish |
| `npm run site` | The landing page |
| `cd desktop && npm install && npm run dist` | The desktop app for your system. `node smoke.mjs <app>` uses it like a person would |

## Where things are

| | |
|---|---|
| `src/server.ts` | HTTP and live updates |
| `src/store.ts` | Canvases, history, search |
| `src/agent.ts`, `src/mcp.ts`, `src/guide.ts` | What agents can do, their tools, and what they are told |
| `src/chat.ts`, `src/brains.ts` | The chat, and running Claude Code, Codex and OpenCode |
| `src/diagram.ts`, `src/areas.ts`, `src/wiki.ts` | Text to diagram, parts of a canvas, `[[links]]` |
| `src/frame.js`, `src/links.ts`, `src/files.ts`, `src/shot.ts` | Inside frames, web links, documents, screenshots |
| `web/board.tsx`, `web/home.tsx` | The canvas and the home page |
| `desktop/`, `site/`, `test/` | The app, the landing page, the tests |

## Rules

- **Never lose someone's work.** Canvases made by older versions must keep opening. Test on a copy in another folder, never on real canvases.
- **Keep the walls.** The server listens on 127.0.0.1 only. Frames stay sandboxed. Agents in the chat get no shell and no files. A change to any of these needs a maintainer's yes first.
- **Stay light.** What agents read costs their user tokens, so count the characters you add to tool descriptions and replies. Ask before adding a dependency.
- **Three systems.** It must work on Windows, Mac and Linux, in light and dark, and on a phone-sized window.
- **Plain words** in the app and the docs. Short sentences, no jargon.
- Branch from `staging` and open the pull request there. Add a line to `CHANGELOG.md` when people will notice the change.
