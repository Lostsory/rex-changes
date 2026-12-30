#!/usr/bin/env bash
# Keep the execution at the end so a partial pipe cannot start an installation.
set -euo pipefail

main() {
  local repo=Lostsory/rex-changes
  local command=${1:-install}
  case "$command" in
    -h|--help) echo 'Usage: bash install.sh [install [--no-shortcut] | update | uninstall]'; return ;;
    --no-shortcut) set -- install "$@" ;;
    install|update|uninstall) ;;
    *) echo "Unknown command: $command" >&2; return 2 ;;
  esac
  if [[ $# -eq 0 ]]; then set -- install; fi
  if ! command -v bun >/dev/null && [[ -x "${BUN_INSTALL:-$HOME/.bun}/bin/bun" ]]; then
    export PATH="${BUN_INSTALL:-$HOME/.bun}/bin:$PATH"
  fi
  command -v rex >/dev/null || { echo 'Open a local Rex terminal and try again.' >&2; return 1; }
  command -v bun >/dev/null || { echo 'Install Bun first: https://bun.sh' >&2; return 1; }

  if [[ "$command" == uninstall ]]; then
    local data=${XDG_DATA_HOME:-}
    [[ "$data" == /* ]] || data="$HOME/.local/share"
    local cli="$data/rex-changes/app/scripts/cli.ts"
    if [[ ! -f "$cli" ]]; then echo 'Rex Changes is not installed.'; return; fi
    bun "$cli" "$@"
    return
  fi
  command -v git >/dev/null || { echo 'Git is required.' >&2; return 1; }

  tmp=$(mktemp -d "${TMPDIR:-/tmp}/rex-changes.XXXXXXXX")
  trap 'rm -rf -- "$tmp"' EXIT
  echo 'Downloading Rex Changes…'
  if ! command -v gh >/dev/null || ! gh api --hostname github.com "repos/$repo/tarball/main" > "$tmp/source.tar.gz" 2>"$tmp/gh.log"; then
    curl -qfsSL --proto '=https' "https://codeload.github.com/$repo/tar.gz/refs/heads/main" -o "$tmp/source.tar.gz" || {
      echo 'Cannot download Rex Changes. For private access, sign in with gh auth login.' >&2
      return 1
    }
  fi
  mkdir "$tmp/source"
  tar -xzf "$tmp/source.tar.gz" -C "$tmp/source" --strip-components=1
  (cd "$tmp/source" && bun scripts/cli.ts "$@")
}

main "$@"
