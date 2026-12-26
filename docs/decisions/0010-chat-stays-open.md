# 10. The chat keeps its agent open

**Decided.** The chat starts your agent program once and keeps it open between messages, for up to four minutes of rest and three resting threads. Before, it started one for every message.

**Why.** Only an open program can hear you in the middle of its work, stop without forgetting, and answer without starting up first. Claude Code, Codex and OpenCode 2 can all do this, each in its own way, so `src/talk.ts` gives them one shape. Forks use the copy each agent makes of its own conversation, so nothing is sent again as text unless the agent forgot it.

**The walls stay.** No shell and no files. `codex app-server` reads your settings file, with your own MCP servers in it, and has no flag to leave it out. So we turn each server off by name, check before the first message that none is left, and stop Codex if one shows up. If anything about that fails, the chat goes back to starting Codex once per message, where a flag leaves the settings out. OpenCode's server listens on 127.0.0.1 with a new password each time.

**What it costs us.** Memory while an agent rests. Three protocols that can change, and Codex calls its one experimental. The one-shot way stays in the code as the way back.
