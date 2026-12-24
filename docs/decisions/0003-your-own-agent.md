# 3. Bring your own agent

**Decided:** the chat runs the Claude Code, Codex or OpenCode already on the computer. Everything else connects over MCP.

**Why:** people already pay for one. We never see a key, an account or a bill, and a better model works here the day it comes out.

**What it costs us:** someone without an agent can draw by hand but cannot ask for things. Each program changes its output now and then, so `src/brains.ts` has to keep up.
