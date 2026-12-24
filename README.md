<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/banner-dark.png">
    <img src="docs/brand/banner-light.png" alt="Skitter. One canvas for you and your agent." width="100%">
  </picture>
</p>

<p align="center"><b>A free, open source infinite canvas that AI agents can read, draw on and remember.</b></p>

<p align="center"><a href="https://skitter-canvas.vercel.app">Website</a> · <a href="#get-the-app">Get the app</a> · <a href="#any-agent-through-mcp">Connect an agent</a> · <a href="site/public/film.mp4">Watch the film</a> · <a href="docs/compare.md">Compare</a></p>

<p align="center">If Skitter is useful to you, a star helps other people find it.</p>

<p align="center"><a href="site/public/film.mp4"><img src="docs/brand/film.webp" alt="Six agents drawing on one canvas, then a drawing race. Opens the film." width="800"></a></p>

Draw it, drop it in, or ask for it. Diagrams, slides, small live pages, films, posts, PDFs and photos sit side by side, and arrows connect any of them. Your agent works on the same canvas. It sees what you change and remembers what you decide.

- **One idea, one item.** Agents write a few lines of text. Skitter draws real shapes you can move, restyle and link.
- **Light on tokens.** An agent reads a canvas of 196 things as a map of 4,703 characters. The full list is 15,135. Then it opens one section at a time.
- **Small to load.** 7 tools in 5,061 characters. Google Stitch, for comparison, has 18 in 53,027. [How this was measured](docs/compare.md).
- **Yours.** It runs on your computer, and everything you make is a plain file.

![The home page](docs/home.webp)

## Get the app

Download it and open it. You do not need Node or a terminal.

| | Download | The first time |
|---|---|---|
| **Windows** | [Installer](https://github.com/ICEQ-JO/sketter-AI/releases/latest/download/Skitter-win-x64.exe) | If Windows warns you, choose **More info**, then **Run anyway** |
| **Mac** | [Apple chip](https://github.com/ICEQ-JO/sketter-AI/releases/latest/download/Skitter-mac-arm64.dmg) or [Intel](https://github.com/ICEQ-JO/sketter-AI/releases/latest/download/Skitter-mac-x64.dmg) | Drag it to Applications and open it. If the Mac blocks it, go to System Settings, Privacy & Security, **Open Anyway** |
| **Linux** | [AppImage](https://github.com/ICEQ-JO/sketter-AI/releases/latest/download/Skitter-linux-x86_64.AppImage), or [.deb](https://github.com/ICEQ-JO/sketter-AI/releases/latest/download/Skitter-linux-amd64.deb) for Ubuntu and Debian | Make the AppImage executable: right-click, Properties, allow running it. It then adds itself to your app menu |

> [!NOTE]
> **Skitter does not have a signing certificate.** They cost money every year, and this is a free side project. That is why Windows and Mac may warn you that they do not know who made it. The code is all here, and GitHub builds the downloads from it in [public](https://github.com/ICEQ-JO/sketter-AI/actions/workflows/app.yml). If you would rather not open an unsigned app, [run it from the code](#run-it-from-the-code).

When there is a new version, an update button appears in the app. On Windows and with the AppImage it restarts into the new version. On a Mac it opens the download page. Every version is in [Releases](https://github.com/ICEQ-JO/sketter-AI/releases).

Your canvases are in the `Skitter` folder in your home folder. **Keep Canvases Somewhere Else** in the menu changes that. To use it with your agents, in any project, press **Connect an agent** on the home page. An agent can open the app by itself when it needs it.

## Run it from the code

Needs Node 22.18 or newer.

```sh
git clone https://github.com/ICEQ-JO/sketter-AI.git
cd sketter-AI
npm install
npm start        # http://localhost:4747
```

To start with something on screen, copy the examples: `mkdir -p projects && cp -r examples/* projects/`.

Your canvases are in `projects/`, which git ignores, or in `~/Skitter` when it is installed as a package. `npm pack` makes that package. It adds a `skitter-canvas` command that starts the app, and `skitter-canvas mcp` for agents.

On the home page, say what you want and press Make it, or start with a blank canvas. Every canvas is below, with a tab for each project. Search looks inside all of them.

## Two ways to work with an agent

### Chat inside the app

Pick who answers next to the message box: [Claude Code](https://claude.com/claude-code), [Codex](https://developers.openai.com/codex/cli) or [OpenCode](https://opencode.ai) (1 or 2), and any model it offers you. You can switch in the middle of a thread. This runs the program already on your computer, so install one and sign in to it once. Skitter never sees your account. In the chat, the agent can use the canvas and search the web, but it cannot run commands or read your files. Ask from the bar at the bottom, or open the chat beside the canvas to read longer answers. Names in a reply take you to that place. Each reply shows its time and tokens, and one button undoes everything it did.

### Any agent through MCP

The easy way is to let the agent do it. Paste this into any agent that can run commands:

```
Set up Skitter for me and connect yourself to it. It is a free canvas we can both draw on.
1. Clone https://github.com/ICEQ-JO/sketter-AI into my home folder. Run npm install, then npm run build in it.
2. Follow connect.md in that folder to add Skitter to your own MCP settings.
3. Tell me if I need to restart you. Then draw a small hello diagram on the canvas hello/first and give me its link.
```

[connect.md](connect.md) has the exact step for Claude Code, Codex, Gemini CLI, OpenCode, Cursor, VS Code and Claude Desktop.

**Connect an agent** on the home page adds Skitter to Claude Code, Codex or OpenCode with one click, for all your projects. By hand, for Claude Code:

```sh
claude mcp add --scope user skitter -- node /path/to/skitter/src/mcp.ts
```

Other agents need the same command, `node /path/to/skitter/src/mcp.ts`. **Connect an agent** also has a message to paste to any other agent, with your own path filled in. The MCP server runs on your computer and starts the app if it is not running.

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

## Linking

Type `[[` in a note, box or heading and pick a name. `[[Name]]` links to that item, section or canvas, here or in another one. Add `#p3` for a PDF page or `#1:30` for a moment in a video, or write `[[Name|words to show]]`. It works in Markdown files and frames too, and frames can use `data-link="Name"` on a button.

The number on the toolbar shows everything tied to the selected item: arrows, its links and what links back to it. Press `F` to follow. `#project/canvas/item` in the address bar leads straight to one item. Agents read and write the same links.

## What can go on a canvas

- **Shapes and arrows**: hand-drawn or clean, nine shapes, five fills. Arrows connect to anything, including frames, videos and files.
- **Sections**: move a section and its contents move too. When you present, each section is a slide.
- **Frames**: anything HTML, CSS and JavaScript can draw. Each runs sandboxed, away from the app and your files.
- **Links**: YouTube, X, LinkedIn posts, Vimeo, Loom, Figma, Spotify, SoundCloud, TikTok, Instagram, Reddit, Google Maps, Google Docs, CodePen. A PDF link becomes the PDF. Other pages become preview cards, and **Reader** keeps a copy of their words beside them. **Whole page** shows a picture of a site that blocks embedding, which you can scroll. Videos, embeds and live pages load only when you click them, so many of them stay light.
- **Files**: PDF with selectable text, DOCX, images, video, audio, HTML, Markdown, CSV tables, text and code. PPTX and XLSX need LibreOffice installed. Search looks inside them.
- **Notes, text and pen drawings.**

LinkedIn profiles block previews, so they show as a simple name card. LinkedIn posts must be public.

![One canvas about Apollo 11: 196 things and 144 connections](docs/canvas.webp)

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

Click a page, video or document to use it: scroll it, press its buttons, follow its links. Drag it as usual, or by its name while it is in use. `Esc` lets go.

Scroll to pan. `Ctrl` + scroll or pinch to zoom.

## Code

`src/store.ts` holds canvases and history, `src/agent.ts` what agents can do, `src/chat.ts` the in-app chat, `src/frame.js` what runs inside frames, `src/diagram.ts` diagram text and layout, `src/areas.ts` finds the parts of a canvas, `web/nav.tsx` the address bar, `web/places.tsx` the map, `web/marks.tsx` the marks, `web/chat.tsx` the chat, `web/home.tsx` the home page, `web/board.tsx` the canvas. `npm test` runs the tests. `site/` is the landing page: `npm run site` opens it, `npm run site:build` builds it. `node scripts/brand.mjs` redraws the banner and share image.

`desktop/` is the desktop app: `cd desktop && npm install && npm run dist` builds it for your system.

`old-prototype/` is the first version, kept for reference.

## Contributing

Pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) says how, and how a change becomes a release.

## Licence

MIT. The photos and archive film in the demo are from NASA.
