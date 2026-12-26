# Changelog

What people will notice in each version. The newest is first.

## 0.8.1, 26 December 2026

- OpenCode in the chat: the list shows only models that can draw, says which are free, and is complete each time. OpenCode's own free models only work inside OpenCode, so they are greyed out. When your usual model is one of those, Default is too.
- When the service behind a model has a problem, the chat says so and what to do.

## 0.8.0, 26 December 2026

- Send a canvas, or a whole project, as one file. Whoever gets it opens it in any browser: they can look around, use the frames and present it, with nothing to install. Your chats, notes and marks stay with you.
- Drop a file like that on the first page of Skitter, or press Open a file, to get your own copy to change. Up to 280 MB of pictures, videos and documents fit in one.
- A project is a book: put its canvases in order as chapters, go from one to the next, and present all of them as one talk.
- Put a PDF, picture, video, website or document on an empty canvas and choose what to make of it: Explain it, Map it or Make a talk.
- Give the agent a picture: paste it, drop it on the chat box or press the picture button, on the first page too. Use this style takes its colors, type and mood for the whole project. Look can start from a picture as well, and a picture on the canvas can be selected and used the same way.
- When an agent worked while you were away, the canvas says what is new and shows it.
- Watch it being made: see a canvas come together, thing by thing.
- Canvases full of moving frames take much less power. Small ones draw less often, tiny ones rest, and what you look at or use runs at full speed. In the desktop app, frames nobody has looked at for a while leave memory and come back as you return. Ctrl K, then "Let every frame run at full speed", turns it off.
- An empty canvas uses no power when nobody is moving: the dunes lie down after 12 seconds.
- Agents can say where a diagram goes, and a section they move takes what is in it along. An arrow back goes around instead of over the first one.
- Long section names use two lines instead of being cut off.
- After a click on a slide, the arrow keys and Esc keep working.
- On a touch screen, one finger moves the canvas. It moves a thing only when that is selected first.
- The chat is new. The agent stays open between messages, so it answers sooner.
- Write while the agent works: your message waits in line, or `Ctrl+Enter` lets the agent hear it right away and change course. What waits can be changed, removed or sent at once.
- Try something else from any reply: you get a copy of the canvas with its own chat, as a tab above the canvas. The original stays as it was. Use the one you like, and go back if you change your mind. Editing a message works the same way.
- Undo what any of the last eight replies drew, not only the last one. What came after stays.
- Try 2 or 3 ways: several agents draw side by side in one reply, each with a name that says how it differs. Keep one, ask for a mix, or bring the others back.
- OpenCode's free models do not work in the chat, and it now says why instead of blaming your usage limit.
- Choose how hard the agent thinks, and see when its memory is almost full.
- Each step of a reply leads to its place on the canvas. Threads can be searched and renamed, and a deleted one can be brought back for a moment.
- What you were writing is still there after a reload.

## 0.7.0, 25 December 2026

- Presenting goes topic by topic, and says which topic and section you are in.
- Present turns the canvas into the plan of your talk: every stop is numbered, a line shows the way, and a strip below holds all of them. Choose slides, everything or what you selected, and click where to start.
- In that plan, drag to change the order, leave things out and put them back.
- A chart as wide as a slide is no longer taken for one.
- Long and wide diagrams can be read: after the whole, the talk goes along them up close.
- Agents know about presenting, and can choose what is in the talk and in which order. They are also told the right version of Skitter.
- Websites are live while you present, and a click in a video, post or document no longer stops the arrow keys and clicker.
- One slide turns into the next at once, with no empty screen in between, and the edges of the screen take the slide's color.
- `G` shows all slides as pictures. A click goes on, `B` makes the screen dark, and the talk has an end.
- Fixed: a frame as high as its window kept growing, and older slides were pushed out of their deck by it.
- Fixed: forms inside a frame did nothing when sent, with the button or with Enter.
- Fixed: `Esc` with the list open ended the talk, and keys pressed quickly were lost.
- Fixed: words typed in a frame right after another change to its text were lost, and the last keys worked as shortcuts instead.
- Fixed: a broken address opens the home page instead of an error.

## 0.6.1, 24 December 2026

- `[[Links]]` are rebuilt. A link never changes where it leads by itself, also when something new gets the same name.
- Typing `[[` lists what is on this canvas, then each of your other canvases with what is on it. What you are about to link to lights up.
- A link that stands on its own is a card: a small picture of what it leads to, with its name and where it is. Links inside a sentence have an icon that says what they lead to.
- Rest the pointer on a link to see what is there. A link to something that is not made yet is dashed and grey, and a click makes it, beside the note you are in.
- Select an item to see dotted lines to what it is linked with. The Links panel lists what is not made yet.
- The link map can show this canvas, this project or everything, and you can drag and zoom it.
- Links in frames show as links, without their brackets.
- You are told when you delete something other things link to.
- If something breaks, you get a message and a way back instead of an empty page.
- Changes made to a canvas by other programs, such as git, show up by themselves and are never written over. You can undo them.
- One broken file no longer stops every canvas. The canvas it belongs to says what is wrong, and nothing in it is changed.
- Names, diagrams and `[[links]]` work in Arabic, Chinese and every other alphabet. Uploaded files keep their names, and text that runs from right to left reads that way.
- Safer: other websites can no longer put Skitter in their pages or load your files. A link in a frame to something that does not exist yet asks before making it.
- Fixed: `Ctrl F` did not find words inside frames and files on the canvas you are on.
- Fixed: a new note had a shadow larger than itself, plain buttons in dark frames could not be read, and Undo in a message could take back a later change.
- Fixed: a text that is only a link could lead to itself, and a heading that got taller kept its old outline.
- Fixed: what could not be saved, for example on a full disk, was gone after a restart. Skitter now tells you and keeps trying.
- Fixed: when an agent's edit was refused, its note for the project was kept anyway. A copy installed as a package now connects agents to itself.
- Fixed: `C`, `C++` and `C#` became the same box in a diagram.
- Fixed: "Undo all of this" also took back what you did while the agent was working.
- Fixed: deleting a canvas while an agent was working there could keep you from getting it back.
- Fixed: words you were typing were lost when an agent changed the same thing, or when Skitter was not running. They now stay on screen until they are saved.
- Fixed: long pasted text and long project notes were cut short.
- Fixed: a seventh canvas in another tab did not open.
- Fixed: a page whose canvas was renamed or deleted, or that lost Skitter, now says so.

## 0.6.0, 24 December 2026

Websites you can use on the canvas, frames that work together, links that keep up, and much faster full canvases.

- Arrows between frames carry values. Move a slider and what it points to follows, and `{name}` in a note shows a value. What you set in a frame is saved.
- Things agents add no longer land on headings or inside sections, and arrows with values get room to be read.
- Presenting shows your slides, also when there are diagrams beside them. Press down to look closer at what stands next to a slide, and G for a list. Sliders work while you present, and frames that share values are shown together.
- The map, the number keys and the names from far away know your slides.
- Fixed: diagrams lost their words when presented from far out, and a slide that was too full was cut off without the agent being told.
- You see what Claude is drawing while it writes it, not only when a piece is finished. When it is done, the view steps back to show all of it.
- Looking at its own work takes an agent about a third of the time, and replies say if something overlaps or does not fit.
- A note that is made wider or higher keeps fitting its text.
- Fixed: on a phone the chat box covered half of the tools, and long messages were squeezed into a narrow column.
- Full canvases are much faster. With 1,000 shapes, moving around is smooth, and a new diagram settles in about a second.
- A new logo.
- In dark mode, the project list on the home page can be read again.
- Websites work on the canvas. Click one to scroll it, follow its links and fill in its forms. In the desktop app this includes sites that refuse to be shown inside another page.
- Point at a video, post, page or document to see that you can click it. When it is small, a second click goes closer.
- `Esc` leaves a website in the desktop app, also while you are typing in it.
- Rename anything and every `[[link]]` to it follows, on every canvas. Undo takes them back.
- A Links panel (`B`) shows what links to an item, in which sentence, and where its name is mentioned but not linked yet. One click links it.
- A link map (`Shift+B`) shows how your canvases connect.
- A mouse wheel moves and zooms smoothly instead of in jumps, and a drag with the hand glides when you let go. The canvas menu can make the wheel zoom.

## 0.5.0, 24 December 2026

The first public version of the desktop app.

- A new home page. Say what you want and watch it get drawn on a canvas.
- Download links for Windows, Mac and Linux.

## 0.4.1

- Choose Claude Code, Codex or OpenCode in the chat, and the model. Switch in the middle of a thread.
- Connect an agent with one click.
- No title bar on the desktop app.

## 0.3.0

- `[[Links]]` between items, sections and canvases, with links back.
- Search looks inside PDFs, documents and other files.
- Reader keeps a page's words beside it. Embeds load only when you click them.

## 0.2.0

- An update button in the app when there is a new version.
