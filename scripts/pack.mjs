// Node does not run TypeScript from inside node_modules, so the published package ships plain JS in lib/.
import fs from 'node:fs'
import { rolldown } from 'rolldown'

fs.rmSync('lib', { recursive: true, force: true })
const build = await rolldown({ input: { cli: 'src/cli.ts', server: 'src/server.ts', mcp: 'src/mcp.ts' }, external: /^[^./]/, platform: 'node' })
await build.write({ dir: 'lib', format: 'esm', entryFileNames: '[name].js', chunkFileNames: '[name]-[hash].js' })
for (const f of ['frame.js', 'frame.css']) fs.copyFileSync(`src/${f}`, `lib/${f}`)
