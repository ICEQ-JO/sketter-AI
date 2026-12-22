# Skitter

A zoomable canvas you and your AI agent edit together. Diagrams, charts, code and notes on one map that also works as a presentation.

You (or the agent) write content. Skitter does the layout and the look.

## Run it

Needs Node 22.18 or newer.

```sh
npm install
npm start        # http://localhost:4747
```

## Connect your agent

Claude Code picks up `.mcp.json` when you open it in this folder. To use Skitter from anywhere:

```sh
claude mcp add --scope user skitter -- node /path/to/skitter/src/mcp.ts
```

The MCP server starts the canvas server if it is not running. There are four tools:

| Tool | Does |
|---|---|
| `list` | Lists canvases |
| `read` | A short outline by default, or full text of only the parts asked for |
| `edit` | Adds, changes, moves or deletes by id. All or nothing |
| `changes` | What you changed, drew or asked since the agent last looked. Can wait for you |

If you change something the agent has not seen yet, its edit to that thing is refused and it is told what you did.

## The format

Each canvas is a plain text file in `canvases/`. Edit it anywhere and the app updates live.

```
section loop "What is an agent?"
  sub "A model in a loop, with tools"
  flow f1 "It stops when the goal is met"
    Goal > *Think* > Act > Observe >done> Answer
    Observe > Think
  stat s1 "50" "turns"
  note n1 "*Stars* highlight the one thing that matters."
```

Blocks: `flow`, `chart` (bar, line, stairs), `code`, `list`, `stat`, `note`. Themes: `dither`, `paper`.

## Keys

`P` present · arrows move between sections · `0` show everything · `F` zoom to selection · `A` ask agent · `E` edit · `D` draw · `N` note · `S` new section · `T` threads · `Ctrl+Z` undo

Drag a section by its title. Scroll to pan, `Ctrl` + scroll or pinch to zoom.

## Code

- `src/core.ts`: the format, edits, diffs and layout. No dependencies; shared by server and browser
- `src/store.ts`: files, history, threads, and what the agent has seen
- `src/server.ts`: local HTTP server with live updates. Only answers this machine
- `src/mcp.ts`: the MCP server
- `web/`: the app

`npm test` runs the tests. `npm run check` checks types.
