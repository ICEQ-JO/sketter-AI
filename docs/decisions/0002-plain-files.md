# 2. Plain files, no database

**Decided:** a project is a folder. Canvases are JSON, frames are HTML, memory is Markdown.

**Why:** you can back it up, search it, put it in git and open it without Skitter. Agents already know how to read these files.

**What it costs us:** we write files carefully and in full, and search builds its own index in memory. Old files must open in every new version.
