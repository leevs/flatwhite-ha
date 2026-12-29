# This fork

`leevs/flatwhite-ha` is [Flatwhite](https://github.com/flatwhiteflow/flatwhite-ha) with sections that upstream does not have yet:

- Covers, and Doors and gates (`feat/covers`)
- Calendar (`feat/calendar`)
- Waste (`feat/waste`)

## Branches

- `main` MUST stay equal to upstream `main`.
- Each section has its own branch. They are stacked in the order above.
- `fork` sits on top of the last one. It holds what only this fork needs: the release workflow and this page. Those changes MUST NOT go on a section branch.

## Install

HACS puts this fork and upstream in the same folder. Only one of them can be installed.

1. In HACS, remove Flatwhite. Dashboards keep their configuration, but show an error until step 3.
2. Open **⋮ → Custom repositories**, remove `flatwhiteflow/flatwhite-ha` and add `https://github.com/leevs/flatwhite-ha` with type **Dashboard**.
3. Download Flatwhite and reload the browser.

To go back to upstream, do the same with the two repositories swapped.

## Release

Versions are `v<upstream version>-fork.<number>`, for example `v1.5.1-fork.1`. The number starts at 1 again for each upstream version.

```sh
git switch fork
git tag v1.5.1-fork.1
git push origin v1.5.1-fork.1
```

The Release workflow then builds the bundle and attaches it to a GitHub release. GitHub Actions MUST be enabled once, on the Actions tab of the fork.

- Fork releases MUST NOT be marked as pre-release. HACS cannot add a repository that has only pre-releases.
- Upstream tags MUST NOT be pushed to this fork. They carry the upstream workflow, which publishes to npm.

## Pull in a new upstream version

```sh
git fetch upstream --no-tags
git switch main && git merge --ff-only upstream/main && git push origin main
git switch feat/covers && git merge main
git switch feat/calendar && git merge feat/covers
git switch feat/waste && git merge feat/calendar
git switch fork && git merge feat/waste
```

Run `bun run check`, `bun run test` and `bun run test:e2e --functional-only` on `fork`. Push the branches, then release. Drop a section branch once upstream has merged it.
