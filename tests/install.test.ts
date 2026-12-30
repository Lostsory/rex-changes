import { expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// The real checker is local and needs no server. Never reload a developer's live session.
const rex = `#!/bin/sh
set -eu
case "$1 $2" in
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
    expect(read().match(/dofile\(/g)).toHaveLength(1)
    expect(existsSync(panel)).toBe(true)
    const first = read()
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
    rmSync(config)
    keys = '[{"keys":["alt+cmd+g"],"action":"existing"}]'
    expect(cli('install').success).toBe(true)
    expect(read()).not.toContain('alt+cmd+g')
    expect(cli('uninstall').success).toBe(true)
    expect(existsSync(config)).toBe(false)
    mkdirSync(join(base, 'app'))
    expect(cli('install').success).toBe(false)
    expect(existsSync(join(base, 'app'))).toBe(true)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}, 30000)
