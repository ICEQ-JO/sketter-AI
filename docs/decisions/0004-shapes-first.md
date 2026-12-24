# 4. Shapes first, frames second

**Decided:** agents draw diagrams from native shapes. HTML frames are only for what shapes cannot do.

**Why:** early versions put a whole overview into one HTML block. It looked fine and nobody could move, recolor or link a single part of it.

**What it costs us:** we keep our own text format and layout in `src/diagram.ts`, and tell agents about it in `src/guide.ts`.
