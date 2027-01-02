# <img src="docs/logo.svg" width="40" alt=""> Rex Changes

[简体中文](README.zh-CN.md)

[![CI](https://github.com/Lostsory/rex-changes/actions/workflows/ci.yml/badge.svg)](https://github.com/Lostsory/rex-changes/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/Lostsory/rex-changes)](https://github.com/Lostsory/rex-changes/releases/latest)
[![MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

Review a coding agent’s edits without leaving your terminal. Open **Git Changes** in [Rex](https://www.superlogical.com/rex), pick a file, and switch between the working copy, changed hunks and a full-file diff. Switch worktrees to review another task while the agent keeps working.

![Search for Git Changes in the Rex Command Palette, open the right pane, and switch worktrees without leaving the original branch in the shell.](docs/screenshots/rex.gif)

25 seconds in Rex · [Rex docs](https://www.superlogical.com/rex/docs) · [Explore the panel](#review-a-change) · [Try the sample project](#try-it-without-changing-rex-settings)

## Features

Rex Changes runs in a Rex split or a standalone terminal. It uses [OpenTUI](https://github.com/anomalyco/opentui) and React.

- **Browse files** in a tree or a flat list. Expand Git-ignored folders on demand or filter to changes only.
- **Review diffs** with adjustable context, see changes throughout the full file, or read the working copy on its own.
- **Open multiple tabs** for syntax-highlighted code, rendered Markdown and images. Each tab remembers your reading position.
- **Right-click a tab** to close several previews at once. Right-click a tab or tree entry to copy its path or reveal it in Finder on macOS.
- **[Find text](#find-in-preview)** with `⌘F` in Rex. Jump between matches in the current preview, including off-screen lines.
- **Copy code or its location.** Select text and press `c` for the code or `⌥⌘C` in Rex for a reference like `src/settings/notifications.ts:24-26`.
- **Switch Git worktrees** in the panel while your original terminal stays in its current directory.
- **Arrange the panes** side by side or stacked. Drag the divider once and the panel remembers each layout’s ratio.
- **Customize the [theme](#appearance-and-limits)** for file states, folders, diffs and syntax highlighting.
- **Review in read-only mode.** The panel never stages files, creates commits or checks out branches.

## Install in Rex

Run this in a local Rex terminal with Git installed. **No global Bun installation is required.** Review the [v0.1.6 installer](https://github.com/Lostsory/rex-changes/blob/v0.1.6/install.sh) first.

```bash
curl -fsSL https://raw.githubusercontent.com/Lostsory/rex-changes/v0.1.6/install.sh | bash
```

The installer downloads the matching v0.1.6 source tag. It reuses stable Bun 1.3.14 or newer from your PATH, Bun home or a previous install. If needed, it downloads [Bun 1.5.0](https://github.com/oven-sh/bun/releases/tag/bun-v1.5.0), checks the archive against a pinned SHA-256 digest and installs it under `rex-changes/app/bin/bun`. It leaves your global Bun, PATH and shell profiles unchanged.

Automatic runtime setup supports macOS and Linux on ARM64 and x86-64. It uses curl, unzip and sha256sum or shasum. On other systems, provide a compatible Bun yourself.

<details>
<summary>Install from a source checkout instead</summary>

These developer commands require Bun 1.3.14 or newer.

```sh
git clone https://github.com/Lostsory/rex-changes.git
cd rex-changes
bun scripts/cli.ts install
```

</details>

In a Rex terminal inside a Git worktree, press **⌘⇧P** to open the Command Palette. Type **Git Changes** and press **Enter**. You can also use **⌥⌘G** if the shortcut is installed, or run `rex do git_changes`. The action uses the foreground process’s directory and opens a right split at 38% width. Opening it again in the same tab and worktree focuses the existing pane.

- The installer copies the runtime to `~/.local/share/rex-changes/app`, installs locked dependencies and adds a marked block to the file reported by `rex config check`. It backs up an existing config before editing it, checks the result and reloads Rex. A failed check or reload triggers a rollback.
- Pass `--no-shortcut` to `install` to use just the command palette. An existing shortcut reported by `rex keymap` for another action is kept. If you previously installed manually, remove your old `require("rex_changes")` and `git_changes` binding first, then run `rex config check && rex config reload`.
- Only install from a trusted checkout. Rex executes the installed Lua when it loads the config. The installer leaves symlinked config files and unmanaged app directories alone.

### Compatibility and diagnostics

Rex configuration loading was tested with Rex CLI 1.0.1 on macOS ARM64. CI covers macOS and Ubuntu and skips the live CLI check when Rex is unavailable. Image and focus events depend on terminal support. After installation, run this in Rex to check versions, theme, action and shortcut without printing paths or configuration contents.

```sh
bash "${XDG_DATA_HOME:-$HOME/.local/share}/rex-changes/app/install.sh" doctor
```

### Update or remove

Copy the install command for the [target release](https://github.com/Lostsory/rex-changes/releases) and replace `| bash` with `| bash -s -- update` to update or `| bash -s -- --no-shortcut` to install without a key binding. Reopen the pane to load an update. Use the installed copy to uninstall offline.

```sh
bash "${XDG_DATA_HOME:-$HOME/.local/share}/rex-changes/app/install.sh" uninstall
```

For a source checkout, update with the following commands.

```sh
git pull --ff-only
bun scripts/cli.ts update
```

To remove the installed copy from that checkout, run

```sh
bun scripts/cli.ts uninstall
```

Uninstall removes the managed block, installed app and its private Bun copy, if present. Config backups, themes, reading preferences and the source checkout stay in place. The installer respects an absolute `XDG_DATA_HOME`. Keep the same data and Rex configuration paths for updates and removal.

### Try it without changing Rex settings

From a source checkout with Bun installed, run

```sh
bun install --frozen-lockfile
./changes --demo
```

The demo creates a temporary Git repository with two working trees. Open `README.md`, select **Preview** and follow **Open sound palette** for an image tab or **Review the rules** for a long diff. In a real repository, run the checkout’s `changes` script from the directory you want to inspect. It opens a split in Rex and runs inline elsewhere. Use `--block BLOCK_ID` to target a particular Rex pane.

## Review a change

![Rex Changes switches between file and diff views, resizes stacked and side-by-side panes, opens an image from Markdown, and switches Git worktrees.](docs/screenshots/review.gif)

27 seconds in [Ghostty](https://ghostty.org/) ([GitHub](https://github.com/ghostty-org/ghostty)) · Switch layouts, resize panes, and follow a Markdown link to an image.

| Control | Action |
| --- | --- |
| Click the project name or press `t` | List worktrees by branch and path. A check marks the current one. Select with the mouse or arrows and Enter. |
| `f` or Tab · `v` | Filter to changed files or show all files · switch tree and list views |
| Click a file or press Space | Open the preview. Drag the divider to resize. |
| Click or drag the scrollbar on the right | Scroll the file list or the preview independently. Scrolling the list keeps the current preview open. |
| Drag the bottom scrollbar, swipe horizontally, use Shift + wheel or press ← / → | Scroll long lines in File, Diff or Full Diff. Line numbers and diff signs stay in place. |
| `⌘F`, `Ctrl+F` or `/` | Find text in the current preview. Enter or ↓ moves forward, Shift+Enter or ↑ moves back, Esc closes Find. |
| Drag over preview text, then press `c` or `Ctrl+C` | Copy visible text without line numbers or diff signs. Esc clears the selection. Without a selection, Ctrl+C quits. |
| Select preview text and press `⌥⌘C` in Rex | Copy the repository-relative location, such as `src/settings/notifications.ts:24-26` or `src/settings/notifications.ts:24`. Diff uses working-copy lines unless only deleted lines are selected. An empty selection leaves the clipboard unchanged. |
| `1` · `2` · `3` | Working file · diff with context · full file with changes highlighted |
| `[` and `]` | Adjust context from 0 to 99 lines per side. The default is 3. |
| `4` | Render Markdown or view an image. Local links open in tabs. Web links open in the browser when clicked. |
| `{` and `}` · `w` | Switch tabs · close the current tab |
| Right-click a preview tab | Close that tab, others, tabs to its left or right, clean tracked files, or all tabs. Close All also clears tabs hidden by the filter. |
| Right-click a tab, file or folder | Copy the absolute path or the path relative to the current worktree, or reveal the item in Finder on macOS. |
| `m` | Open the menu for the active preview tab or, with the preview closed, the selected tree item. Use ↑/↓ and Enter to choose, Esc to cancel. |
| Enter · Esc | Expand a preview · return to the previous view |
| `?` · `r` · `q` | Show shortcuts · refresh files and redraw icons · quit |

Click the split icon next to Expand in the preview tab bar to switch between stacked and side-by-side panes. Rex Changes remembers the layout and each divider ratio across projects and restarts. Below 57 columns, the button disappears and the panes stack temporarily. Widen the terminal to restore the layout.

Switching worktrees keeps the filter, layout and split ratio. It closes the old preview tabs and changes only the panel process’s directory. The original terminal stays where it was. Detached worktrees display a short commit ID.

**All files** shows Git-ignored files and folders in dim text. Expand an ignored folder to load its immediate children. The file count and flat list include loaded files only. Ignored files open from disk and stay out of **Changed** and diff totals. Local settings such as `.env` may contain secrets, so check the preview before sharing your screen.

The panel checks for changes in the background every two seconds and skips unchanged views. It pauses on terminal blur and checks again on focus. Diff shows the net change against HEAD, including staged and unstaged edits. Untracked files appear as additions. Green means added, orange modified, red with a strike deleted, and lilac renamed. Git may report a rename as a deletion and an addition. Blue folders contain changes.

## Find in preview

Press `⌘F` to open Find in the upper-right corner of the preview. Search is case-insensitive and matches literal text across the current preview, including off-screen rows. Select a single line of text before opening Find to use it as the query. Diff searches the displayed hunks. Switch to Full Diff to include unchanged lines, or File to search just the working copy.

![Find in a diff with the current match and total count](docs/screenshots/find.png)

With Find open, select text on one line in the preview and press `⌘F` or `Ctrl+F` to search for it instead. Without a new selection, the shortcut selects the existing query and keeps your place in the results. Press `c` or `Ctrl+C` to copy selected preview text without changing the query.

With shortcuts enabled, the Rex integration sends ⌘F to the Changes pane and opens Rex Find in other panes. An existing custom binding takes precedence. In standalone terminals or with shortcuts disabled, use Ctrl+F or `/`.

## Syntax highlighting

File, Diff and Full Diff highlight code automatically. Markdown Preview uses the language after the opening fence, such as `ts`, `swift` or `python`. [PrismJS](https://github.com/PrismJS/prism) runs locally and ships with the panel. No extra plugin or runtime download is needed for highlighting.

![TypeScript syntax colors in a Rex file preview](docs/screenshots/syntax.png)

The [language list](src/tui/syntax.ts) includes JavaScript, TypeScript, JSX, TSX, Swift, Kotlin, C/C++, Python, Rust, Go, shell scripts and JSON. Each diff hunk has its own syntax context. Unsupported languages, large previews and slow parses keep the original text and diff markings.

## Appearance and limits

From a source checkout or the installed app directory (`${XDG_DATA_HOME:-$HOME/.local/share}/rex-changes/app`), run `./changes --init-theme` to create `~/.config/rex-changes/theme.json` without overwriting an existing file. Override any subset of the [default theme](src/theme/theme.default.json), run `./changes --check-theme` and reopen the panel.

```json
{
  "folders": { "changed": "#e5c18b", "showDot": true },
  "files": { "unchanged": "#999999" },
  "syntax": { "enabled": true, "keyword": "#c79af2", "string": "#a6d68b" }
}
```

- Set `files.ignored` and `folders.ignored` to customize the color of Git-ignored names.
- Use `find.current` and `find.currentText` for the active match’s background and text. Set `find.other` for the other matches’ background.
- Set `syntax.enabled` to `false` to turn off syntax colors. Highlighting skips previews over 12,000 rows or 262,144 UTF-16 code units of input and stops after 1.5 seconds or 60,000 colored spans.
- Theme settings respect `XDG_CONFIG_HOME`. Text and Markdown mode names are saved under `~/.local/state/rex-changes` or `$XDG_STATE_HOME/rex-changes`.
- Minimum size is 28 columns by 7 rows. Image support depends on the terminal. Zed’s locally installed Seti icons are optional. Use a Nerd Font for fallback glyphs.
- Text file previews are limited to 2 MiB, lines to 4,096 characters and individual Git outputs to 32 MiB. Images are limited to 16 MiB and 40 megapixels. Only the first frame or page is shown.
- Use trusted local repositories. Git and local image decoders process their contents. Resolve conflicts and manage submodules outside the panel.

## Development

```sh
bun install --frozen-lockfile
bun run check
bun test
bash -n install.sh && sh -n changes && sh -n scripts/demo.sh
bun pm pack --dry-run
```

[Git](src/git/) implements the [ReviewSource interface](src/core/review.ts). The [terminal host](src/hosts/) connects it to the [UI](src/tui/). Tests use temporary repositories and the OpenTUI test renderer. CI runs on macOS and Linux. The Rex-specific config check runs where the CLI is available.

Licensed under the [MIT License](LICENSE).

[Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)
