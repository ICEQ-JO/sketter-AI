# Skitter

An infinite canvas you share with an AI agent. Draw boxes and arrows by hand, or ask for a diagram, a slide deck, an interactive explainer or an app screen. Drop in videos, posts, PDFs, Word files and images. Then connect, move and edit any of it.

![The home page](docs/home.png)

It runs on your computer and your work is plain files.

![A canvas](docs/canvas.png)

## Run it

Needs Node 22.18 or newer.

```sh
git clone https://github.com/ICEQ-JO/sketter-AI.git
cd sketter-AI
npm install
npm start        # http://localhost:4747
```

To start with something on screen, copy the examples: `mkdir -p projects && cp -r examples/* projects/`.

Your canvases are in `projects/`, which git ignores, or in `~/Skitter` when it is installed as a package. `npm pack` makes that package. It adds a `skitter-canvas` command that starts the app, and `skitter-canvas mcp` for agents.

On the home page, say what you want and press Start, or make a blank canvas. The sidebar holds every project and canvas. Search looks inside all of them.

## Two ways to work with an agent

**Chat inside the app.** This runs the [Claude Code](https://claude.com/claude-code) program already on your computer. Install it and run `claude` once to sign in. Skitter never sees your account. In the chat, the agent can use the canvas and search the web, but it cannot run commands or read your files. Ask from the bar at the bottom, or open the chat beside the canvas to read longer answers. Names in a reply take you to that place. Each reply shows its time and tokens, and one button undoes everything it did.

**Any agent through MCP.** Claude Code finds `.mcp.json` when opened in this folder. To use it from anywhere:

```sh
claude mcp add --scope user skitter -- node /path/to/skitter/src/mcp.ts
```

Other agents need the same command, `node /path/to/skitter/src/mcp.ts`. **Connect an agent** on the home page shows it with your own path filled in, ready to copy. The MCP server runs on your computer and starts the app if it is not running.

| Tool | Does |
|---|---|
| `list` | Projects and canvases |
| `read` | A short map of the canvas, or the full content of chosen sections and items, including text inside PDFs and Word files |
| `write` | Adds frames, links, files and notes |
| `diagram` | Draws a whole diagram of native, editable shapes from a few lines of text |
| `edit` | Small find and replace edits, arrows, layout, and the project's look |
| `see` | A screenshot, so the agent can check its work |
| `changes` | What you changed since it last looked. Can wait for you |

If you edit something the agent has not seen yet, its edit is refused and it is told what you changed.

### Memory

Agents keep lasting decisions in `notes.md`, one per project, and read it before they start. See and edit it from the canvas menu under **What agents remember**. Several agents can work on one canvas: each is told what you and the others changed since it last looked.

[How this compares with Figma, Stitch, tldraw, Excalidraw and others](docs/compare.md), with token counts.

### Marks

Press `C`, then click anything or drag around an area, and write what should change. Inside a slide or page, a mark lands on the exact heading, button or picture. Make as many as you like and send them together from the chat, or send one straight away with `Ctrl+Enter`.

The agent gets each mark with what it is pinned to, makes the change and clears it. Marks follow what they are on when you move it. Agents connected through MCP see them too, in `read` and `changes`.

### Diagrams from text

The agent writes this, and Skitter lays it out. Every shape stays movable and editable.

```
direction right
app: App server (round, green, tint)
hit: In cache? (diamond, orange, dither)
db: Postgres (cylinder, blue)
group Your servers (gray): app, hit, db
app > hit
hit > db: no (dashed red)
```

## What can go on a canvas

- **Shapes and arrows**: hand-drawn or clean, nine shapes, five fills. Arrows connect to anything, including frames, videos and files.
- **Sections**: move a section and its contents move too. When you present, each section is a slide.
- **Frames**: anything HTML, CSS and JavaScript can draw. Each runs sandboxed, away from the app and your files.
- **Links**: YouTube, X, LinkedIn posts, Vimeo, Loom, Figma, Spotify, Google Docs, CodePen. Other pages become preview cards.
- **Files**: PDF, DOCX, images, video, audio, HTML, text and code. PPTX and XLSX need LibreOffice installed.
- **Notes, text and pen drawings.**

LinkedIn profiles block previews, so they show as a simple name card. LinkedIn posts must be public.

## Files

```
projects/
  biology/              a project
    design.css          the look shared by every frame in it
    notes.md            what agents remember about it
    assets/             uploaded files
    photosynthesis/     a canvas
      canvas.json       positions, notes, arrows
      hero.html         one file per frame
```

Deleted canvases go to `projects/.trash`.

## Keys

Press `?` in the app for all of them. The ones worth learning first:

- `Ctrl+K` finds anything: a tool, a canvas, or something you drew.
- `R` box, `D` decision, `A` arrow, `P` pen, `T` text, `S` section.
- `Ctrl` + arrow key adds the next box, already linked. `Tab` does it while you type.
- Drag a dot on any side to connect. Drop it on empty space to make a new box there.
- `0` shows everything, `Shift+P` presents, `/` goes to the chat, `C` marks something for the agent.

### Finding your way

Big headings and sections become a map of the canvas by themselves. Zoom out and their names stay readable.

The bar at the top works like a browser's address bar. It says where you are, goes back and forward, and finds things.

- `Ctrl+F` opens it. Type to search, use the arrow keys to look at each match, `Enter` to stay or `Esc` to return to where you were. `F3` goes to the next match.
- `Alt` + left and right arrow go back and forward, also between canvases. So do the side buttons of a mouse.
- `1` to `9` jump to a part of the canvas, `Page Down` and `Page Up` go through them in order, and `0` shows everything.
- `F` follows a connection from the selected item to what it links to.
- Small pointers at the edges show what is just out of sight. If you end up in empty space, one button brings you back.
- `M` keeps the map open at the side. **Save this view** keeps a spot you return to often.

Scroll to pan. `Ctrl` + scroll or pinch to zoom.

## Code

`src/store.ts` holds canvases and history, `src/agent.ts` what agents can do, `src/chat.ts` the in-app chat, `src/frame.js` what runs inside frames, `src/diagram.ts` diagram text and layout, `src/areas.ts` finds the parts of a canvas, `web/nav.tsx` the address bar, `web/places.tsx` the map, `web/marks.tsx` the marks, `web/chat.tsx` the chat, `web/home.tsx` the home page, `web/board.tsx` the canvas. `npm test` runs the tests.

`old-prototype/` is the first version, kept for reference.

## Licence

MIT
