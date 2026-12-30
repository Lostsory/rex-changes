# Contributing to Rex Changes

Start with a small, reproducible example. Use the [demo](README.md#try-it-without-changing-rex-settings) for screenshots and avoid sharing private repositories or configuration. See [SECURITY.md](SECURITY.md) for private reports.

## Local development

Use Git and Bun 1.5.0 to match CI. From the repository root, run

```sh
bun install --frozen-lockfile
bun run check
bun test
bash -n install.sh && sh -n changes && sh -n scripts/demo.sh
bun pm pack --dry-run
```

The test suite uses temporary repositories. Without the Rex CLI, the Rex configuration test is skipped. For changes to the integration, test in Rex as well and state which version you used. The installer updates a real Rex configuration when run outside the tests.

## Pull requests

Keep review actions read-only. Put Git operations in `src/git`, reusable behavior in `src/core` and terminal presentation in `src/tui`. Cover behavior changes in the existing tests. Include a screenshot for visible changes and update both READMEs for user-facing options.

## Releases

Keep the package version, installer tag, installer tests and both README commands in sync. After CI passes, tag the tested commit, publish the matching GitHub release and verify the installation from that tag.
