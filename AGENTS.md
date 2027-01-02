# AGENTS.md: AI Chat to HTML

For AI assistants working on this repository. [README.md](README.md) has the layout, and [desktop/README.md](desktop/README.md) the commands.

- The web and desktop apps share one set of screens, in `docs/web-app/`. Edit them there. `desktop/renderer/` and `desktop/lib/` are copies.
- `docs/` is the published website, so nothing for maintainers goes in it.
- Raising `version` in `desktop/package.json` on `main` releases a new version of the app. Don't raise it unless you are asked to.
- Work on a branch and open a pull request. The owner merges.

## Package updates

Electron and the other npm packages update, merge and release by themselves once the tests pass. Read [.github/automatic-updates.md](.github/automatic-updates.md) before changing a package's version, a workflow, a test that opens the app, or how versions and release notes are written.

- Never test for a package's exact version; test for the lowest that works. An exact one stops every later update.
- Never skip or loosen a test to let an update through, and keep the test that opens the real app.
- Leave package updates to Dependabot unless you are asked. If one fails, fix what it shows on a branch of your own.
- The monthly release covers package updates only. Everything else still waits for the owner to merge and release.
