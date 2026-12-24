# 8. Links stay where they lead

**Decided:** `[[Name]]` stays plain text, with no hidden id. After every change Skitter compares where each link leads now with where it led before. If something was renamed, or something new took the name, the link gets new words so it leads to the same thing. Only the person or an agent changing the link itself can send it elsewhere.

**Why:** links were looked up by name each time, so a new note called "Cell" quietly took over every link to another one. An id in the file would also fix that, but then a link typed by hand, by an agent or in a text editor would be a second class of link, and the files would be harder to read.

**How it reads:** a link gets a longer address only when its name is no longer the only one, and keeps the word it showed: `[[animals#Cell|Cell]]`. A name that became a whole sentence is not put into other people's text. Undo puts the old words back.

**What it costs us:** a change on one canvas can edit text on another. Those edits are not steps to undo there. When two things already share a name before anyone links to them, the closest one is meant: this canvas, then this project, then a canvas of that name, then anywhere.
