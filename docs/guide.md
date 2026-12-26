# Using Skitter

[Agents](#agents) · [Diagrams from text](#diagrams-from-text) · [Linking](#linking) · [What can go on a canvas](#what-can-go-on-a-canvas) · [Files](#files) · [Keys](#keys)

## Agents

### Chat inside the app

Pick who answers next to the message box: [Claude Code](https://claude.com/claude-code), [Codex](https://developers.openai.com/codex/cli) or [OpenCode](https://opencode.ai) (1 or 2), and any model it offers you. You can switch in the middle of a thread. This runs the program already on your computer, so install one and sign in to it once. Skitter never sees your account. In the chat, the agent can use the canvas and search the web, but it cannot run commands or read your files. Ask from the bar at the bottom, or open the chat beside the canvas to read longer answers. Names in a reply take you to that place. Each reply shows its time and tokens.

#### While it works

- `Enter` puts your next message in line. You can change it, remove it, or send it now.
- `Ctrl+Enter` steers: the agent reads it in the middle of its work and changes course. If it was already finishing, your message is simply next.
- **Stop** ends the turn. What was in line waits until you press Send.
- Paste, drop or add pictures. Any other file you drop on the chat goes on the canvas, and the agent is told about it.

#### Going another way

- **Try something else from here** opens a copy of the canvas, with a chat that remembers everything up to that point. **Edit** and **Try again** do the same, and start from the canvas as it was at that message. The original is never touched.
- The copies stand as tabs above the canvas. Click one to look, click its name again to rename it. **Use this one** puts it in the place of the original, and **Go back to the original** undoes that. The `×` deletes a copy.
- **Undo what this drew** takes back one reply, also an older one. What you and others did since stays. It works for the last eight replies that drew something, until Skitter restarts.
- **Try 3 ways** asks three agents at once. Their drawings stand side by side, each with a name that says how it differs. **Keep** the one you like, and bring the others back if you change your mind. Or ask for a mix. Three agents also use three times the tokens.

#### Showing it a picture

Paste a picture into the chat box, drop it there, or press the picture button. This works on the first page too. Up to six go with one message. Then say what it is for, or pick one of the buttons:

- **Use this style** takes its colors, type, shapes and mood, and gives the whole project that look. You can also start from **Look**, then **Take it from a picture**.
- **Rebuild it here** makes what the picture shows out of real things you can change.

A picture that is on the canvas already works too: select it and ask. Pictures you send are kept in the project's `assets` folder, and go to the agent you use.

### Any agent through MCP

The easy way is to let the agent do it. Paste this into any agent that can run commands:

```
Set up Skitter for me and connect yourself to it. It is a free canvas we can both draw on.
1. Clone https://github.com/ICEQ-JO/skitter into my home folder. Run npm install, then npm run build in it.
2. Follow connect.md in that folder to add Skitter to your own MCP settings.
3. Tell me if I need to restart you. Then draw a small hello diagram on the canvas hello/first and give me its link.
```

[connect.md](../connect.md) has the exact step for Claude Code, Codex, Gemini CLI, OpenCode, Cursor, VS Code and Claude Desktop.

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

[How this compares with Figma, Stitch, tldraw, Excalidraw and others](compare.md), with token counts.

### Marks

Press `C`, then click anything or drag around an area, and write what should change. Inside a slide or page, a mark lands on the exact heading, button or picture. Make as many as you like and send them together from the chat, or send one straight away with `Ctrl+Enter`.

The agent gets each mark with what it is pinned to, makes the change and clears it. Marks follow what they are on when you move it. Agents connected through MCP see them too, in `read` and `changes`.

## Diagrams from text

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

## A canvas that runs

Arrows between frames carry values. Ask for something you can try, such as "teach me photosynthesis", and the agent draws controls, a model and readouts, joined by arrows. Move a slider and everything after it follows.

- Sliders, boxes and answers work right away. Drag the frame by any other part.
- The value is written on the arrow, or how many values when there are several. Delete the arrow and the frame goes back to its own starting value. Draw it from somewhere else and it takes that value.
- An arrow from a single control can be labelled with another name. A CO₂ slider with an arrow labelled `light` drives `light`.
- `{rate}` in a note or shape shows the value called `rate`, if an arrow brings it.
- What you set or answer is saved, and agents can read it.

## Linking

Type `[[` in a note, box or heading and pick from the list. What is on this canvas comes first and lights up as you move through the list. Under it are your other canvases, each with what is on it. `[[Name]]` links to that item, section or canvas. Add `#p3` for a PDF page or `#1:30` for a moment in a video, or write `[[Name|words to show]]`. It works in Markdown files and frames too, and frames can use `data-link="Name"` on a button.

A heading or note that is only a link becomes a card, with a small picture of what it leads to. Click it to select it, and once more to go there. **Words** above it turns it back into plain words, **Card** does the opposite, and Enter lets you change the text.

Inside a sentence, a small icon says what a link leads to: a canvas, a note, a frame and so on. Rest the pointer on a link to see what is there before you go. A dashed grey link leads to something that is not made yet. Click it, and a note with that name appears beside it.

A link never changes where it leads by itself:

- Rename something and every link to it follows, on every canvas. Links that show their own words keep them. Links inside uploaded files are the exception: Skitter never changes your files, so those stay as written.
- Make something new with a name that is already linked to, and those links still lead to the first one. They then say which one they mean, like `[[animals#Cell|Cell]]`.
- Delete something and its links turn dashed. Bring it back and they work again.

Select an item to see dotted lines to what it is linked with on this canvas.

The number on the toolbar shows everything tied to the selected item: arrows, its links and what links back to it. Click it or press `B` for the Links panel: each link with the sentence it is in, and places that mention the name without linking it. **Link** turns a mention into a link. With nothing selected, the panel is about the whole canvas, with a list of what is not made yet. `Shift` + `B` opens the link map: this canvas and what it touches, this project, or everything.

Press `F` to follow a link. `#project/canvas/item` in the address bar leads straight to one item. Agents read and write the same links.

## What can go on a canvas

- **Shapes and arrows**: hand-drawn or clean, nine shapes, five fills. Arrows connect to anything, including frames, videos and files.
- **Sections**: move a section and its contents move too. See [Presenting](#presenting).
- **Frames**: anything HTML, CSS and JavaScript can draw. Each runs sandboxed, away from the app and your files. Small ones move a little less often to save power, and what you look at or use runs at full speed. To turn that off, press `Ctrl K` and choose "Let every frame run at full speed".
- **Links**: YouTube, X, LinkedIn posts, Vimeo, Loom, Figma, Spotify, SoundCloud, TikTok, Instagram, Reddit, Google Maps, Google Docs, CodePen. A PDF link becomes the PDF. Any other website is a page you click and use: scroll it, follow its links, fill in its forms. **Card** makes it small, and **Reader** keeps a copy of its words beside it. Many sites refuse to be shown inside another page. The desktop app opens them anyway, and in a browser you get a picture that scrolls. Videos, embeds and websites load only when you click them, so many of them stay light.
- **Files**: PDF with selectable text, DOCX, images, video, audio, HTML, Markdown, CSV tables, text and code. PPTX and XLSX need LibreOffice installed. Search looks inside them.
- **Notes, text and pen drawings.**

LinkedIn profiles block previews, so they show as a simple name card. LinkedIn posts must be public.

![One canvas about Apollo 11: 196 things and 144 connections](canvas.webp)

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
- `0` shows everything, `Shift+P` presents (see [Presenting](#presenting)), `/` goes to the chat, `C` marks something for the agent.

### Presenting

Press `Shift+P` or Present. The canvas itself becomes the plan: every stop has a number, a line shows the way, and all stops stand in a strip below. Choose the slides, everything, or what you had selected. `Enter` starts.

- Two or more slides of the same size are the talk, in reading order. Without slides, each stop is a section, a diagram, a frame, or a set of frames that share values. It goes topic by topic: everything under one big heading, then the next.
- `→`, `Space`, a click or a clicker goes on, `←` goes back. When something is too small to read, the talk first shows all of it and then goes along it up close.
- `↓` looks closer at what stands beside a slide: an article, a post, a diagram. `↑` comes back.
- `G` shows all slides. A number and `Enter` goes to one. `B` makes the screen dark. `Esc` leaves. On a phone, swipe.
- In the plan, click a stop to start there, drag it in the strip to move it, and use its × to leave it out. What is left out is faded: click it to put it in. With keys: `←` and `→` choose where to start, with `Shift` they move the stop, `Delete` leaves it out.
- Everything works while you present: videos play, posts can be clicked, PDFs, documents and websites scroll, sliders move. In a browser, some websites do not allow themselves to be shown inside another page. Those are a picture that scrolls; the desktop app shows them for real.
- Click into a website and it gets your keys, so you can type. Move the pointer off it and the arrow keys and clicker turn slides again.
- An agent can set up the talk for you: ask it what to show and in which order.
- An agent can keep working on the canvas meanwhile. A slide that listens for clicks keeps them.

### Books

Open a project from the first page to see its canvases as chapters. Drag them into order, or use `Alt` + left and right arrow. **Present all** goes through every chapter as one talk, and a small bar on each canvas leads to the one before and after.

### Sending a canvas

Press Send on a canvas, or on a project for all of its chapters. You get one HTML file to mail, message or put on any website. It opens in a browser without Skitter: look around, use the frames, present. Nothing in it can be changed.

- Your chats, your notes for agents and your marks are not in it. Everything else on the canvas is, so look at it before you send it.
- YouTube plays on its own page, a Word file is a download, and websites and posts need the internet.
- To change it, drop the file on the first page of Skitter. It becomes a new project of your own. Frames in it run sealed off, as they always do.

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

Scroll to pan. `Ctrl` + scroll or pinch to zoom. If you want the mouse wheel to zoom by itself, choose **Make the mouse wheel zoom** in the canvas menu. Touchpads keep moving the canvas.
