# Automatic updates

AI Chat to HTML's desktop app is built on Electron and uses other npm packages. GitHub keeps them up to date, and releases a new version of the app, without anyone doing anything unless a test fails. This page says how it works and what to do when it needs you.

## What happens, and when

1. **Every week**, Dependabot (GitHub's update service) looks for new versions. It leaves a new version alone for 5 days, or 14 for a big one such as Electron 45 to 46, in case it turns out to be faulty. Then it opens a pull request. Electron always has a pull request of its own, and the other small updates share one.
2. **The tests run on that pull request.** The "Build" workflow builds the app on Windows, Mac and Linux and opens the real app on all three.
3. **If everything passes, the pull request merges itself.** If anything fails, it stays open and nothing changes. Merging alone releases nothing.
4. **On the 1st of each month**, the "App updates" workflow looks at what has changed since the last release. If Electron or a package inside the app has been updated, it starts the "Build" workflow. That builds and tests a new version, and only if everything passes does it put the new version number on `main` and publish the release. However many updates there were, big or small, they go out in one release.

Updates to packages used only to build or test the app merge in the same way, but don't cause a release.

## What needs you

- **The GitHub Actions update, a few times a year.** GitHub doesn't let a workflow change workflows, so this pull request waits for you. When its tests have passed, choose **Squash and merge**. Don't leave it for more than 90 days: Dependabot can then stop all updates until you merge or close one of its pull requests.
- **An update that failed.** See below.
- **Releases with your own changes.** If the app has changes of yours that you haven't released, the monthly release waits, and the updates go out with your next release. The same happens if the version in `desktop/package.json` isn't the last one released. The "App updates" run says which changes it's waiting for.
- **After 60 quiet days**, GitHub turns off timed workflows in a public repository. If that happens, open **Actions → App updates** and choose **Enable workflow**.

## When an update fails

Open the pull request, then **Details** beside the red cross.

- **A download or a timeout failed:** choose **Re-run failed jobs**. The pull request merges itself if it passes.
- **Only "Merge the Dependabot update" failed:** `main` probably changed at the same moment. Write `@dependabot rebase` as a comment, and the update is tested and merged again.
- **The app or a test needs changing:** make the change on `main` in an ordinary pull request, then write `@dependabot rebase` as a comment on the update. It's tested again with your change, and merges itself if it passes.
- **You don't want this version:** close the pull request. Dependabot won't offer that version again, but will offer the next one. To leave out a whole big version, comment `@dependabot ignore this major version` instead.

## Changing how it works

| To | Do this |
|---|---|
| look for a release now | **Actions → App updates → Run workflow** |
| release more or less often | change the `cron` line in `.github/workflows/app-updates.yml`; the comment above it gives examples |
| stop automatic releases | **Actions → App updates → … → Disable workflow** |
| stop updates merging themselves | delete the `dependabot-merge` job in `.github/workflows/build.yml` |
| change how long a new version waits | change `cooldown` in `.github/dependabot.yml` |
| take back a faulty release | delete the release on GitHub so that nobody else downloads it, undo the update on `main` with **Revert** on its pull request, then release a higher version as usual. Close the pull request if Dependabot offers the same update again |

## The files

| File | What it does |
|---|---|
| `.github/dependabot.yml` | what Dependabot looks for, how often, and how long it waits |
| `.github/workflows/build.yml`, job `dependabot-merge` | merges an update once every check has passed |
| `.github/workflows/app-updates.yml` | the monthly look |
| `.github/app-update.mjs` | decides whether a release is due, and writes the new version into `desktop/package.json`, `desktop/package-lock.json` |
| `.github/workflows/build.yml`, input `update` | builds, tests and publishes that version; the job `publish` puts it on `main` |

`node .github/app-update.mjs check` says whether a release is due. It needs the full history and the tags, and changes nothing.

## For whoever changes the code, people and AI assistants

- **Don't test for a package's exact version**, for example that Electron is `^45.5.0`. The next update would fail that test and never merge. If a version matters, test for the lowest one that works.
- **Keep the test that opens the real app.** It's what makes it safe to merge updates unread. Never skip or loosen a test to let an update through.
- **If you add a test job** to `.github/workflows/build.yml`, add it to `needs` in `dependabot-merge` too.
- **If you move the app's files**, change the `APP` list at the top of `.github/app-update.mjs`. It decides which changes of your own hold a release back.
- **If you change where the version is written, or how the release notes are laid out**, change `apply` in `.github/app-update.mjs` to match. Try it in a copy you can throw away: `node .github/app-update.mjs apply 0.3.2`.
- **A commit that only makes the app work with an update** can end its message with the line `App-update: yes`, so that it doesn't hold the monthly release back. Anything a user would notice is not one of those. With **Squash and merge**, put the line in the message of the merged commit.
- **The automatic release covers only the updates.** It doesn't mean other changes may be merged or released without the owner.
