---
name: check-skitter
description: Check a change to Skitter's code before saying it is done. Use after editing src/, web/, desktop/ or site/, and before a commit or pull request.
---

Follow "Before you say it is done" in [docs/agents/working.md](../../../docs/agents/working.md).

Run the first three at the same time: `npm run check`, `npm test`, `npm run build`. Then `node scripts/look.mjs`, and open all three pictures it names. To look at one canvas, add its name: `node scripts/look.mjs /tmp/look '#demo/web-request'`.

Finish by saying what you checked, what you saw, and what you could not check.
