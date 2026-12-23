# Connect an agent to Skitter

This page is written for AI agents. If you are a person, give your agent this:

```
Set up Skitter for me and connect yourself to it. It is a free canvas we can both draw on.
1. Clone https://github.com/ICEQ-JO/sketter-AI into my home folder. Run npm install, then npm run build in it.
2. Follow connect.md in that folder to add Skitter to your own MCP settings.
3. Tell me if I need to restart you. Then draw a small hello diagram on the canvas hello/first and give me its link.
```

## Steps for the agent

1. **Check Node.** `node --version` must be 22.18 or newer. If it is missing or older, ask the person before installing anything.
2. **Get Skitter.** If they already have a copy, use it. Otherwise:
   ```sh
   git clone https://github.com/ICEQ-JO/sketter-AI.git
   cd sketter-AI
   npm install
   npm run build
   ```
3. **Add it to your own settings** as a local (stdio) MCP server named `skitter`, for all projects. The command is `node`. Its one argument is the full path to `src/mcp.ts` in that folder. Find your row below. Keep every server that is already in the file.
4. **Reload.** Most agents only see a new server after a restart or in a new session. Tell the person if that is needed.
5. **Try it.** Call `diagram` with canvas `hello/first` and a few lines such as `you: You (person)`, `me: Your agent (round, blue)`, `you > me: hello`. Then give them the link: http://localhost:4747/#hello/first

You do not need to start the app. The MCP server starts it when it is not running. There is no account or key, and everything stays on this computer.

## Where each agent keeps it

Replace `/full/path` with the real one.

| Agent | How |
|---|---|
| Claude Code | `claude mcp add --scope user skitter -- node /full/path/src/mcp.ts` |
| Codex | `codex mcp add skitter -- node /full/path/src/mcp.ts` |
| Gemini CLI | `gemini mcp add -s user skitter node /full/path/src/mcp.ts` |
| OpenCode 1 and 2 | `opencode mcp add skitter --global -- node /full/path/src/mcp.ts` |
| Cursor | the JSON below, in `~/.cursor/mcp.json` |
| Claude Desktop | the JSON below. Settings, Developer, Edit Config opens the file. Quit the app fully afterwards |
| VS Code | Run **MCP: Add Server** from the command palette, choose Command (stdio), and enter `node /full/path/src/mcp.ts` |
| Anything else | Add a local stdio server with that command. Most use the JSON below |

```json
{ "mcpServers": { "skitter": { "command": "node", "args": ["/full/path/src/mcp.ts"] } } }
```

## If it does not work

- **`node` not found:** apps opened from the desktop may not see it. Use the full path from `which node` (`where node` on Windows) as the command.
- **Port 4747 is taken:** set `SKITTER_PORT` to another number in the server's environment.
- **Tools do not show up:** start a new session, then check the agent's own list of MCP servers.
