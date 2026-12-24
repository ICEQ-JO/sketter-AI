# Contributing

Everyone is welcome. Fix something, add something, or open an issue about what annoys you.

1. Fork the repo and branch from `staging`.
2. `npm install`, then `npm start`. To work on the look, run `npm run serve` in one terminal and `npm run dev` in another.
3. Run `npm run check` and `npm test`.
4. Open a pull request into `staging`. Say what changed, with a picture if you can see it.

A fix or a small improvement can go straight to a pull request. For a new feature, a new dependency or a change to how something works, open an [idea](https://github.com/ICEQ-JO/sketter-AI/issues/new?template=idea.yml) first so we can agree on it.

Using an agent is fine. [AGENTS.md](AGENTS.md) is written for it. You are still the author, so try the change yourself and keep the description short.

## How a change reaches people

| Where | What it is |
|---|---|
| `staging` | The next version. Changes meet here and get tried |
| `main` | The version people have |
| A tag, such as `v0.2.0` | GitHub builds and tests the app on Linux, Windows and Mac and makes a draft release. Publishing it shows the update button in everyone's app |

To release: raise the version in `package.json` on `staging`, merge it into `main`, then `git tag v0.2.0 && git push origin v0.2.0`. Try the draft's files, then press Publish.
