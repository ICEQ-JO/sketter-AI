# 11. Another way is a copy of the canvas

**Decided.** Going another way from a message copies the canvas together with the thread. The copy is a **version**: it stands as a tab above the canvas, and can take the place of the original or be deleted. Trying 3 ways is one reply in one thread, with a drawing for each way and **Keep** on each of them.

**Why.** At first a fork copied only the conversation. Two threads then drew over the same canvas, had the same name, and one kept talking about things the other had removed. Three ways were three threads to switch between. The chat and the canvas have to say the same thing, or neither can be trusted.

**How it is kept.** A version is a folder like any canvas, in `.versions` inside the canvas it belongs to. So it is renamed, moved and deleted with it. Links, search and the home page do not see versions, or every name would be there twice. Using a version swaps the two folders, so the original is still there and one click brings it back.

**What it costs us.** A copy of the frames on disk for each version, and a small packed copy of the canvas for each of the last 40 messages, to start from the right moment. Undo does not reach back past a swap.
