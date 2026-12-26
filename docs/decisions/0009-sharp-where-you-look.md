# 9. Sharp where you look

**Decided:** the canvas tells every frame how often it may draw, by how big it is on the screen and whether someone uses it. The four biggest, and any frame that is used, pointed at or presented, run at full speed. Smaller ones draw 12 or 6 times a second, and tiny ones stand still. In the desktop app, a frame nobody has seen for 30 seconds leaves memory, and a picture stands in for it.

**Why:** all frames ran at full speed all the time, however small. A canvas with 20 animated frames, zoomed out, took 131 to 137% of one processor core on a laptop. It takes 51 to 54% now, and zooming has shorter gaps. An eye does the same: sharp in the middle, coarse around it.

**Why not stop everything small:** a canvas that moves is the point of making one. 12 and 6 pictures a second still look alive.

**The wall:** frames stay sandboxed. A frame hears one new message, how often to draw, and can say two new things: that it was used, and that it makes sound. A frame can lie about both, and then only keeps itself running. The page can ask the desktop app for one new thing, a picture of a part of its own window.

**What it costs us:** `requestAnimationFrame` and `performance.now` inside a frame are ours. A frame that moves a fixed step each time it draws goes slower while it is small. Timers are left alone, so a drawing loop made with `setInterval` saves nothing. A frame that left memory starts over when it comes back, so one that was touched, makes sound or is joined by an arrow never leaves. With everything in view, memory stays the same.
