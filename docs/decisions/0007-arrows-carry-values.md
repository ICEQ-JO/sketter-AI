# 7. Arrows carry values

**Decided:** a frame can send small values out, and an arrow brings them to other frames and to `{names}` in notes. The person sees the wire, and can unplug it or plug it in elsewhere without asking an agent. What they set in a frame is saved in `values.json`.

**Why:** a picture of how something works is weaker than a small model of it you can change. Hidden shared state would also work, but nobody could see or rewire it.

**The wall:** frames stay sandboxed, with no more network, files or access to the app than before. The page takes only plain names and values, up to 20,000 characters a frame, and passes them on as data. A frame can now receive what another frame sent, but only along an arrow. Frames could already load pictures from any https address, so a frame that is wired to another could put what it receives in such an address.

**What it costs us:** 656 more characters in what agents read first. Values are not steps to undo. A change stops after 24 steps, so arrows in a circle cannot hang the page. A frame in a chain loads even when it is out of sight.
