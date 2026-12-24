# Releasing

Only a maintainer releases, and an agent only when a maintainer asks for it.

1. **Get `staging` ready.** Tests pass, `CHANGELOG.md` has the new version at the top, and `version` in `package.json` is raised with `npm version X.Y.Z --no-git-tag-version`. A new feature raises the middle number, a fix the last.
2. **Try it.** `cd desktop && npm run dist`, then `node smoke.mjs out/Skitter-linux-x86_64.AppImage`, or the app for your system. Ask an agent for something real on the home page.
3. **Move it.** Merge `staging` into `main`, then `git tag vX.Y.Z && git push origin vX.Y.Z`. Never move or reuse a tag.
4. **Wait for the build.** GitHub builds and uses the app on Windows, Mac and Linux, then makes a draft with 15 files. "The job was not acquired by Runner" means no Mac was free: `gh run rerun ID --failed`.
5. **Write the notes** in plain words, from the changelog. Keep the line about the certificate.
6. **Publish.** Everyone's app looks for a new version when it opens and then every hour, so this reaches people at once.
7. **Check it.** The links in the README answer, and an older app shows the update button and comes back as the new version.
8. **The website** is separate. `npm run site:build` makes `site/dist`, which is deployed to Vercel by hand.

If a release is bad, publish a fixed one with a higher number. Taking it down does not help people who already have it.
