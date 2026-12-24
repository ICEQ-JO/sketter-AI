<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/banner-dark.png">
    <img src="docs/brand/banner-light.png" alt="Skitter. One canvas for you and your agent." width="100%">
  </picture>
</p>

<p align="center"><b>A free, open source infinite canvas that AI agents can read, draw on and remember.</b></p>

<p align="center"><a href="https://skitter-canvas.vercel.app">Website</a> · <a href="#get-the-app">Get the app</a> · <a href="#work-with-your-agent">Connect an agent</a> · <a href="site/public/film.mp4">Watch the film</a> · <a href="docs/guide.md">Guide</a> · <a href="docs/compare.md">Compare</a></p>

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
| **Windows** | [Installer](https://github.com/ICEQ-JO/skitter/releases/latest/download/Skitter-win-x64.exe) | If Windows warns you, choose **More info**, then **Run anyway** |
| **Mac** | [Apple chip](https://github.com/ICEQ-JO/skitter/releases/latest/download/Skitter-mac-arm64.dmg) or [Intel](https://github.com/ICEQ-JO/skitter/releases/latest/download/Skitter-mac-x64.dmg) | Drag it to Applications and open it. If the Mac blocks it, go to System Settings, Privacy & Security, **Open Anyway** |
| **Linux** | [AppImage](https://github.com/ICEQ-JO/skitter/releases/latest/download/Skitter-linux-x86_64.AppImage), or [.deb](https://github.com/ICEQ-JO/skitter/releases/latest/download/Skitter-linux-amd64.deb) for Ubuntu and Debian | Make the AppImage executable: right-click, Properties, allow running it. It then adds itself to your app menu |

> [!NOTE]
> **Skitter does not have a signing certificate.** They cost money every year, and this is a free side project. That is why Windows and Mac may warn you that they do not know who made it. The code is all here, and GitHub builds the downloads from it in [public](https://github.com/ICEQ-JO/skitter/actions/workflows/app.yml). If you would rather not open an unsigned app, [run it from the code](#run-it-from-the-code).

When there is a new version, an update button appears in the app. On Windows and with the AppImage it restarts into the new version. On a Mac it opens the download page. Every version is in [Releases](https://github.com/ICEQ-JO/skitter/releases).

Your canvases are in the `Skitter` folder in your home folder. **Keep Canvases Somewhere Else** in the menu changes that. To use it with your agents, in any project, press **Connect an agent** on the home page. An agent can open the app by itself when it needs it.

## Work with your agent

**In the app.** Pick Claude Code, Codex or OpenCode next to the message box, and say what you want. Skitter runs the program you already have and never sees your account. One button undoes everything a reply did.

**From anywhere else.** Press **Connect an agent** on the home page, and your agent can open, read and draw on your canvases from any project. For Gemini CLI, Cursor, VS Code and others, [connect.md](connect.md) has the exact step.

An agent writes a few lines like these, and Skitter draws shapes you can move:

```
direction right
app: App server (round, green, tint)
hit: In cache? (diamond, orange, dither)
db: Postgres (cylinder, blue)
group Your servers (gray): app, hit, db
app > hit
hit > db: no (dashed red)
```

**Point at what you mean.** Press `C`, click anything and write what should change. The agent gets your words together with the exact shape, heading or button.

**It remembers.** Decisions are kept in a plain `notes.md` for each project, and every agent reads it first.

![One canvas about Apollo 11: 196 things and 144 connections](docs/canvas.webp)

## Learn more

- [Using Skitter](docs/guide.md): agents, marks, links, files and keys
- [How it compares](docs/compare.md) with Figma, Stitch, tldraw, Excalidraw and others, with token counts
- [How it works](docs/architecture.md) inside, and [why](docs/decisions/README.md) it was made this way
- [What changed](CHANGELOG.md) in each version
- [Security](SECURITY.md): what agents can and cannot reach
- [Getting help](SUPPORT.md)

## Run it from the code

Needs Node 22.18 or newer.

```sh
git clone https://github.com/ICEQ-JO/skitter.git
cd skitter
npm install
npm start        # http://localhost:4747
```

To start with something on screen, copy the examples: `mkdir -p projects && cp -r examples/* projects/`.

Your canvases are in `projects/`, which git ignores, or in `~/Skitter` when it is installed as a package. `npm pack` makes that package. It adds a `skitter-canvas` command that starts the app, and `skitter-canvas mcp` for agents.

On the home page, say what you want and press Make it, or start with a blank canvas. Every canvas is below, with a tab for each project. Search looks inside all of them.

## Contributing

Everyone is welcome, also for a first pull request. [CONTRIBUTING.md](CONTRIBUTING.md) says how, and [AGENTS.md](AGENTS.md) has the map of the code for you and your agent.

## License

[MIT](LICENSE). Use it, change it, sell what you make with it. The photos and archive film in the demo are from NASA.
