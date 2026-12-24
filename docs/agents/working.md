# Working on Skitter

Read [AGENTS.md](../../AGENTS.md) first. This page is the longer version.

## Before you change anything

1. Read the [glossary](../../GLOSSARY.md) and use its words.
2. Look through the [decisions](../decisions/README.md). If your change goes against one, say so and ask.
3. For anything past a small fix, find or open an issue, so two people do not build the same thing.

## While you work

- Make the smallest change that solves it. Code here is dense and has few comments. A comment says why, never what.
- Match what is around you: no semicolons, single quotes, small functions, plain CSS with variables.
- Add an op to `src/types.ts` and handle it in `Board.apply`. Do not write canvas files from anywhere else.
- Text people read goes in short, plain sentences. No jargon and no exclamation marks.
- Changed what an agent can do? Update the tool in `src/mcp.ts`, the guide in `src/guide.ts`, and `docs/guide.md`.

## Before you say it is done

1. `npm run check` and `npm test`.
2. A new behavior gets a test in `test/skitter.test.ts`. Test what a person or agent would notice.
3. Touched `web/` or `src/frame.js`? `npm run build && npm run test:web` draws, types, drags and presents in a real browser, in under a minute. A new way to work on the canvas gets a test in `test/web/use.test.ts`. When one fails, it names a picture of what it saw.
4. `npm run build && node scripts/look.mjs` opens a throwaway copy and saves pictures in light, dark and phone size. Look at them.
5. Touched `desktop/`, `src/server.ts` or `src/brains.ts`? Build the app and run `desktop/smoke.mjs` on it.
6. Changed how things are drawn, moved or saved? Run `npm run speed`. Close other heavy programs first.
7. Add a line to `CHANGELOG.md` if people will notice.

Say what you checked, and what you could not. Windows and Mac run on GitHub when you open the pull request.

## Things that have caught us

- **A canvas that is open in a real app is someone's work.** Use `SKITTER_DIR` with a copy, and another `SKITTER_PORT`.
- **Chromium limits what a page in the background may do.** Screenshots go through one queue in `src/shot.ts` for that reason.
- **Agent programs on Windows are `.cmd` files.** `src/brains.ts` finds the real program behind them.
- **AppImage and Electron leak their settings** into programs they start. `desktop/main.js` and `src/brains.ts` clean them.
- **HTML inside an SVG gets its own layer in Chrome.** A few hundred make moving around slow, so words on arrows stand beside the lines.
- **Every save sends the whole canvas.** Things that happen to many items at once have to go in one request.
- **With less motion, every change on the page still takes 1 ms.** A browser test that reads a place right after a change gets the old one. `at` in `test/web/use.test.ts` waits until it stands still.
- **A frame's size can change after it loads.** `Board.measure` moves what is below it.
- **Text moved from the guide to a tool can change what agents do.** Without the diagram example in `src/guide.ts`, Claude Sonnet moved finished diagrams around by hand in 6 of 8 runs instead of 2 of 8, for twice the tokens. Two runs did not show it. Compare old and new with real runs, eight or more each.
