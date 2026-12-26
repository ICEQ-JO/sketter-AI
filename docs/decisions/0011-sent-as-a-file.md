# 11. Sent as a file

**Decided:** to show a canvas to someone, you send one HTML file. It holds the canvas and the real Skitter viewer, and opens in any browser. Dropped into Skitter it becomes a copy they can change.

**Why:** we do not host canvases ([decision 1](0001-on-your-computer.md)), and most people you want to show something to will not install an app first. A file needs no account and no server.

**Why the real viewer, not a picture or a PDF:** the point of a canvas is that sliders move and frames run. Using the same code also means there is no second viewer to keep right.

**The wall:** a file someone sent you is not to be trusted. Its frames are sandboxed as always, only web addresses on the open internet are kept, never your own computer or network, and it opens as a new project so it cannot touch yours. Chats, notes for agents and marks are never put in a file.

**What it costs us:** the viewer adds about 3.4 MB to each file. A file is a copy, so later changes do not reach the people who have it. YouTube refuses to play inside a file, so it is a link there.
