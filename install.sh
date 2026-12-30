#!/usr/bin/env bash
# Keep the execution at the end so a partial pipe cannot start an installation.
set -euo pipefail

# Keep the release and digests in sync with oven-sh/bun's SHASUMS256.txt.
runtime_version=1.5.0

download_bun() {
  local target expected actual musl=''
  case "$(uname -s)" in
    Darwin) target=bun-darwin ;;
    Linux)
      target=bun-linux
      if compgen -G '/lib/ld-musl-*.so.1' >/dev/null; then musl=-musl; fi ;;
    *) echo 'Automatic Bun setup supports macOS and Linux. Install Bun 1.3.14+ first.' >&2; return 1 ;;
  esac
  case "$(uname -m)" in
    arm64|aarch64) target="$target-aarch64$musl" ;;
    x86_64|amd64) target="$target-x64$musl-baseline" ;;
    *) echo 'No bundled Bun for this CPU. Install Bun 1.3.14+ first.' >&2; return 1 ;;
  esac
  case "$target" in
    bun-darwin-aarch64) expected=f194c2c97c18cf3b1e55b5be86bcc6f31d8fb614e196da266986df44027e6e67 ;;
    bun-darwin-x64-baseline) expected=4a680c67c2534ead464546ef32f541a74de6559790ff9876e029e937d0dfc4ec ;;
    bun-linux-aarch64) expected=24f0230bcb70747cf48920197a22ba4e057d67636381a3a764b6a77f7062f159 ;;
    bun-linux-x64-baseline) expected=95e57eecbe15d4570b0353bad0e9eee33656c8a4e533aee867781adbe2da701d ;;
    bun-linux-aarch64-musl) expected=b5f0ded586b0df8b01e6ed6747c7e34fe3deed2f3e2a5600c5c43172b2af2d43 ;;
    bun-linux-x64-musl-baseline) expected=a68553da0160d45be95d8eca6d4a34320877edf6e5b81286d69080cd956bfa74 ;;
    *) return 1 ;;
  esac
  command -v unzip >/dev/null || { echo 'Automatic Bun setup requires unzip.' >&2; return 1; }
  echo "Downloading Bun $runtime_version for Rex Changes only ($target)..."
  curl -qfsSL --proto '=https' --retry 2 -o "$tmp/bun.zip" \
    "https://github.com/oven-sh/bun/releases/download/bun-v$runtime_version/$target.zip"
  if command -v sha256sum >/dev/null; then
    actual=$(sha256sum < "$tmp/bun.zip")
  else
    actual=$(shasum -a 256 < "$tmp/bun.zip")
  fi
  [[ "${actual%% *}" == "$expected" ]] || { echo 'Bun checksum mismatch. Installation stopped.' >&2; return 1; }
  unzip -p "$tmp/bun.zip" "$target/bun" > "$tmp/bun"
  chmod 755 "$tmp/bun"
  [[ "$("$tmp/bun" --version)" == "$runtime_version" ]] || { echo 'Cannot run downloaded Bun.' >&2; return 1; }
}

# @opentui/core requires Bun >= 1.3.14. Ignore broken installs and prereleases.
compatible() {
  local version
  [[ "$1" == /* && -x "$1" ]] || return 1
  version=$("$1" --version 2>/dev/null) || return 1
  [[ "$version" =~ ^([0-9]+)\.([0-9]+)\.([0-9]+)$ ]] || return 1
  (( BASH_REMATCH[1] > 1 || (BASH_REMATCH[1] == 1 && (BASH_REMATCH[2] > 3 ||
      (BASH_REMATCH[2] == 3 && BASH_REMATCH[3] >= 14))) ))
}

main() {
  local repo=Lostsory/rex-changes release=v0.1.4
  local command=${1:-install}
  case "$command" in
    -h|--help) echo 'Usage: bash install.sh [install [--no-shortcut] | update | doctor | uninstall]'; return ;;
    --no-shortcut) set -- install "$@" ;;
    install|update|doctor|uninstall) ;;
    *) echo "Unknown command: $command" >&2; return 2 ;;
  esac
  if [[ $# -eq 0 ]]; then set -- install; fi
  [[ "$command" == doctor ]] || command -v rex >/dev/null || { echo 'Open a local Rex terminal and try again.' >&2; return 1; }
  local data=${XDG_DATA_HOME:-}
  [[ "$data" == /* ]] || data="$HOME/.local/share"
  local app="$data/rex-changes/app" bun_path='' candidate fallback='' bundled=0
  if [[ "$command" == uninstall && ! -f "$app/scripts/cli.ts" ]]; then
    echo 'Rex Changes is not installed.'
    return
  fi
  for candidate in "$(type -P bun || true)" "${BUN_INSTALL:-$HOME/.bun}/bin/bun" "$HOME/.bun/bin/bun" "$app/bin/bun"; do
    if [[ "$candidate" == "$app/bin/bun" && ! -f "$app/.rex-changes-install.json" ]]; then continue; fi
    if [[ -z "$fallback" && "$candidate" == /* && -x "$candidate" ]]; then fallback=$candidate; fi
    if compatible "$candidate"; then
      bun_path=$candidate
      if [[ "$candidate" == "$app/bin/bun" ]]; then bundled=1; fi
      break
    fi
  done

  if [[ "$command" == uninstall || "$command" == doctor ]]; then
    [[ -f "$app/scripts/cli.ts" ]] || { echo 'Rex Changes is not installed.' >&2; return 1; }
    bun_path=${bun_path:-$fallback}
    [[ -n "$bun_path" ]] || { echo 'No Bun runtime available. Reinstall before uninstalling.' >&2; return 1; }
    "$bun_path" "$app/scripts/cli.ts" "$@"
    return
  fi
  command -v git >/dev/null || { echo 'Git is required.' >&2; return 1; }

  tmp=$(mktemp -d "${TMPDIR:-/tmp}/rex-changes.XXXXXXXX")
  trap 'rm -rf -- "$tmp"' EXIT
  echo "Downloading Rex Changes ${release}..."
  if ! command -v gh >/dev/null || ! gh api --hostname github.com "repos/$repo/tarball/refs/tags/$release" > "$tmp/source.tar.gz" 2>"$tmp/gh.log"; then
    curl -qfsSL --proto '=https' "https://codeload.github.com/$repo/tar.gz/refs/tags/$release" -o "$tmp/source.tar.gz" || {
      echo 'Cannot download Rex Changes. Check your connection and retry.' >&2
      return 1
    }
  fi
  mkdir "$tmp/source"
  tar -xzf "$tmp/source.tar.gz" -C "$tmp/source" --strip-components=1
  if [[ -z "$bun_path" ]]; then
    download_bun
    bun_path="$tmp/bun"
    bundled=1
  fi
  if [[ "$bundled" == 1 ]]; then export BUN_INSTALL_CACHE_DIR="$tmp/cache"; fi
  (cd "$tmp/source" && REX_CHANGES_BUNDLE_BUN="$bundled" "$bun_path" scripts/cli.ts "$@")
}

main "$@"
