# Security

Found a way to make Skitter do something it should not? Please [report it privately](https://github.com/ICEQ-JO/sketter-AI/security/advisories/new), not in a public issue. Say what you did and what happened. Fixes go into the newest version only.

## What Skitter protects

- **Your canvases stay on your computer.** Skitter has no account and no server of its own. What you send to an agent goes to that agent's provider, and links you add load from their own sites.
- **The app answers only to your own computer.** Nothing on your network or the internet can open it.
- **Frames are sandboxed.** HTML that an agent writes runs away from the app and your files.
- **Agents in the chat cannot run commands or read your files.** They can use the canvas and search the web. Agents you connect through MCP keep whatever rights you gave them in their own app.

A way around any of these is a security problem, and we want to hear about it.

The apps are not signed with a certificate. Download them only from [Releases](https://github.com/ICEQ-JO/sketter-AI/releases).
