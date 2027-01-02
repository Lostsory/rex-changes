import { expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// The real checker is local and needs no server. Never reload a developer's live session.
const rex = `#!/bin/sh
set -eu
case "$1 \${2:-}" in
  'version ') echo 'rex 1.0.1' ;;
  'config check')
    if [ -n "$REAL_REX" ]; then exec "$REAL_REX" "$@"; fi
    actions='[]'
    if grep -q 'dofile(' "$REX_CONFIG" 2>/dev/null; then actions='[{"name":"git_changes"}]'; fi
    printf '{"path":"%s","actions":%s}' "$REX_CONFIG" "$actions" ;;
  'keymap --json')
    printf '{"config":{"path":"%s"},"bindings":%s}' "$REX_CONFIG" "$TEST_KEYS" ;;
  'config reload')
    if [ -f "$TEST_DIR/fail" ]; then echo 'reload failed' >&2; exit 1; fi ;;
  *) exit 1 ;;
esac
`
test('managed Rex installation preserves config, conflicts and previous releases', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rex install test-'))
  const config = join(dir, 'init.lua')
  const base = join(dir, 'rex-changes')
  const panel = join(base, 'app', 'panel.mjs')
  const original = 'rex.bind("alt+h", "pane.focus.left")'
  const read = () => readFileSync(config, 'utf8')
  let keys = '[]'
  function cli(...args: string[]) {
    return Bun.spawnSync([process.execPath, 'scripts/cli.ts', ...args], {
      cwd: join(import.meta.dir, '..'),
      env: {
        ...process.env,
        PATH: dir + ':' + process.env.PATH,
        REAL_REX: Bun.which('rex') ?? '',
        XDG_DATA_HOME: dir,
        XDG_CONFIG_HOME: dir,
        REX_CONFIG: config,
        TEST_DIR: dir,
        TEST_KEYS: keys,
      },
    })
  }
  try {
    writeFileSync(join(dir, 'rex'), rex, { mode: 0o755 })
    writeFileSync(config, original)
    expect(cli('install').stderr.toString()).toBe('')
    expect(read()).toContain('alt+cmd+g')
    expect(read()).toContain('copy_location = true')
    expect(read().match(/dofile\(/g)).toHaveLength(1)
    expect(existsSync(panel)).toBe(true)
    const first = read()
    const report = cli('doctor')
    expect(report.success).toBe(true)
    expect(report.stdout.toString()).toContain('Registered')
    expect(report.stdout.toString()).not.toContain(dir)
    expect(read()).toBe(first)
    expect(cli('install').success).toBe(true)
    expect(read()).toBe(first)
    writeFileSync(panel, 'previous release')
    writeFileSync(join(dir, 'fail'), '')
    expect(cli('install', '--no-shortcut').success).toBe(false)
    expect(read()).toBe(first)
    expect(readFileSync(panel, 'utf8')).toBe('previous release')
    rmSync(join(dir, 'fail'))
    expect(cli('update').success).toBe(true)
    expect(readFileSync(panel, 'utf8')).toContain('startPanel')
    writeFileSync(config, first + '\n-- my edits\n')
    expect(cli('uninstall').success).toBe(true)
    expect(read()).toBe(original + '\n-- my edits\n')
    expect(readdirSync(base)).toEqual([])
    expect(cli('uninstall').success).toBe(true)
    expect(cli('doctor').success).toBe(false)
    rmSync(config)
    keys = '[{"keys":["alt+cmd+g"],"action":"existing"}]'
    expect(cli('install').success).toBe(true)
    expect(read()).not.toContain('alt+cmd+g')
    expect(read()).not.toContain('copy_location')
    expect(cli('uninstall').success).toBe(true)
    expect(existsSync(config)).toBe(false)
    mkdirSync(join(base, 'app'))
    expect(cli('install').success).toBe(false)
    expect(existsSync(join(base, 'app'))).toBe(true)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}, 30000)

test('piped Bash installer uses GitHub or HTTPS, cleans up and removes itself offline', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rex bash-'))
  const root = join(import.meta.dir, '..')
  const config = join(dir, 'init.lua')
  const panel = join(dir, 'rex-changes', 'app', 'panel.mjs')
  const temp = join(dir, 'temporary files')
  const archive = join(dir, 'source.tar.gz')
  const script = readFileSync(join(root, 'install.sh'))
  let version = '1.3.13'
  function pipe(via: string, ...args: string[]) {
    return Bun.spawnSync(['bash', '-s', '--', ...args], {
      cwd: dir,
      stdin: script,
      env: {
        ...process.env,
        PATH: dir + ':' + process.env.PATH,
        REAL_REX: Bun.which('rex') ?? '',
        REAL_BUN: process.execPath,
        TEST_BUN_VERSION: version,
        HOME: dir,
        BUN_INSTALL: join(dir, '.bun'),
        XDG_DATA_HOME: dir,
        XDG_CONFIG_HOME: dir,
        REX_CONFIG: config,
        TEST_DIR: dir,
        TEST_KEYS: '[]',
        TMPDIR: temp,
        ARCHIVE: archive,
        VIA: via,
      },
    })
  }
  try {
    mkdirSync(temp)
    writeFileSync(join(dir, 'bun'), `#!/bin/sh
      if [ "$1" = --version ]; then echo "$TEST_BUN_VERSION"; exit 0; fi
      exec "$REAL_BUN" "$@"
    `, { mode: 0o755 })
    writeFileSync(join(dir, 'rex'), rex, { mode: 0o755 })
    writeFileSync(join(dir, 'gh'), '#!/bin/sh\n[ "$VIA" = gh ] && [ "$4" = repos/Lostsory/rex-changes/tarball/refs/tags/v0.1.6 ] && cat "$ARCHIVE"\n', { mode: 0o755 })
    writeFileSync(join(dir, 'curl'), `#!/bin/sh
      [ "$VIA" = curl ] || exit 1
      case "$*" in
        *codeload.github.com/Lostsory/rex-changes/tar.gz/refs/tags/v0.1.6*|*bun/releases/download/*) ;;
        *) exit 1 ;;
      esac
      while [ "$#" -gt 0 ]; do
        if [ "$1" = -o ]; then cp "$ARCHIVE" "$2"; exit $?; fi
        shift
      done
      exit 1
    `, { mode: 0o755 })
    const files = ['src', 'scripts', 'changes', 'changes.lua', 'install.sh', 'panel.mjs', 'LICENSE', 'package.json', 'bun.lock']
    expect(Bun.spawnSync(['tar', '-czf', archive, ...files.map((f) => './' + f)], { cwd: root }).success).toBe(true)
    const offline = pipe('offline')
    expect(offline.stderr.toString()).toContain('Cannot download Rex Changes')
    expect(offline.success).toBe(false)
    // The fake download is a source tarball, never a valid Bun archive.
    const invalid = pipe('curl')
    expect(invalid.success).toBe(false)
    expect(invalid.stderr.toString()).toContain('Bun checksum mismatch')
    expect(existsSync(config)).toBe(false)
    expect(existsSync(panel)).toBe(false)
    version = '1.3.14'
    expect(pipe('curl', '--no-shortcut').success).toBe(true)
    expect(existsSync(join(dir, 'rex-changes', 'app', 'bin', 'bun'))).toBe(false)
    expect(readFileSync(config, 'utf8')).not.toContain('alt+cmd+g')
    writeFileSync(panel, 'previous')
    expect(pipe('gh', 'update').success).toBe(true)
    expect(readFileSync(panel, 'utf8')).toContain('startPanel')
    expect(pipe('offline', 'doctor').success).toBe(true)
    expect(pipe('offline', 'uninstall').success).toBe(true)
    expect(existsSync(config)).toBe(false)
    expect(existsSync(panel)).toBe(false)
    expect(readdirSync(temp).filter((name) => name.startsWith('rex-changes.'))).toEqual([])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}, 30000)
