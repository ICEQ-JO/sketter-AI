# 5. Agents read a map first

**Decided:** `read` returns a short map of the canvas. The full text comes only for the parts an agent asks for.

**Why:** a test canvas with 196 items is 15,135 characters as a full list and 4,703 as a map. Agents read a canvas often, and each read costs the person tokens. [How it was measured](../compare.md).

**What it costs us:** one more call when the agent needs detail. Names have to be good, because the map is mostly names.
