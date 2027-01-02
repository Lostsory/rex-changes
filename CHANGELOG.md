# Changelog

## [0.1.6](https://github.com/Lostsory/rex-changes/releases/tag/v0.1.6)

- Scroll the file list and preview independently. Drag the bottom scrollbar, swipe horizontally, use Shift + wheel or press ← / → to read long lines in File, Diff and Full Diff. Line numbers and diff signs stay fixed.
- Copy selected preview text while Find is open. Select text on one line and press `⌘F` or `Ctrl+F` to replace the query. With no new selection, the current match stays in view.
- Redraw file and folder icons after wake, focus changes and terminal resizing. Press `r` to refresh the panel and redraw icons manually.

![File list and preview scrollbars in the demo repository](docs/screenshots/scrollbars.png)

## [0.1.5](https://github.com/Lostsory/rex-changes/releases/tag/v0.1.5)

- Right-click a preview tab to close it, other tabs, tabs to the left or right, unmodified tracked files, or all tabs. The menu acts on the tab you clicked without switching previews.
- Right-click a tab, file or folder to copy its absolute or worktree-relative path, or reveal it in Finder on macOS. Press `m` to open the menu for the active tab or the selected tree item when the preview is closed.
- Reduce memory use by sizing images to the preview pane, decoding one image at a time and storing running match counts for text and diff searches. The panel and background workers use Bun’s low-memory mode.

![Preview tab menu with Close All highlighted in the demo repository](docs/screenshots/context-menu.png)

## [0.1.4](https://github.com/Lostsory/rex-changes/releases/tag/v0.1.4)

- Browse Git-ignored files in **All files** and preview them from disk. **Changed** and the diff totals continue to exclude them.
- Expand ignored folders one level at a time. The file count and flat list include only files loaded so far.
- Distinguish ignored entries by their muted labels and icons. Customize the label colors with `files.ignored` and `folders.ignored`.

![Ignored build output and node_modules alongside tracked and changed files in the demo repository](docs/screenshots/ignored.png)

## [0.1.3](https://github.com/Lostsory/rex-changes/releases/tag/v0.1.3)

- Search the current preview with `⌘F` in Rex, or use `Ctrl+F` or `/`. Jump between matches with Enter and Shift+Enter. The floating search box leaves the preview modes visible.
- Select text and press `⌥⌘C` in Rex to copy a repository-relative path and line range. Press `c` to copy just the text.
- Find the new shortcuts in the `?` menu and customize match colors in the `find` section of the theme.

![Search results in a diff preview](docs/screenshots/find.png)

## [0.1.2](https://github.com/Lostsory/rex-changes/releases/tag/v0.1.2)

- Highlight code in File, Diff and Full Diff, plus tagged code blocks in Markdown Preview. Language grammars ship with the app.
- Keep word-level diff highlights, line backgrounds and text selection. Parse code in a background worker and fall back to plain text for large or slow inputs.
- Customize eight syntax colors in `theme.json` or turn them off with `syntax.enabled`.

![TypeScript syntax colors in Rex Changes](docs/screenshots/syntax.png)

## [0.1.1](https://github.com/Lostsory/rex-changes/releases/tag/v0.1.1)

- Drag to select text in File, Diff, Full Diff and Markdown previews. Press `c` or `Ctrl+C` to copy. Releasing the mouse leaves the clipboard untouched.
- Copy visible text without line numbers or diff signs. Indentation and blank lines between selected rows are preserved.
- Press Esc to clear the selection. Ctrl+C still quits when there is no selection.

![Selected code and the copy shortcut in a Rex diff preview](docs/screenshots/selection.png)

## [0.1.0](https://github.com/Lostsory/rex-changes/releases/tag/v0.1.0)

First public release.

- Open a read-only Git review pane from the Rex command palette or run it in a standalone terminal.
- Browse all files or only changes, with tree and list views, worktree switching and multi-file tabs.
- Compare focused hunks and full diffs, preview Markdown and images, and follow local links.
- Resize stacked or side-by-side previews and save layout and theme preferences.
- Check for changes in a background worker, skip unchanged views and pause on terminal blur.
- Install from a versioned script with an optional private Bun runtime, configuration rollback and offline diagnostics.
