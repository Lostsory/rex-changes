import { test, expect } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { loadTheme } from '../src/theme/theme'
import defaults from '../src/theme/theme.default.json'

test('personal theme supports partial overrides, validation and non-destructive setup', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rex theme-'))
  const path = join(dir, 'rex-changes', 'theme.json')
  const cli = (flag: string) =>
    execFileSync(join(import.meta.dir, '..', 'changes'), [flag], {
      cwd: dir,
      env: { ...process.env, XDG_CONFIG_HOME: dir },
      encoding: 'utf8',
      stdio: 'pipe',
    })
  try {
    expect(loadTheme(path)).toEqual({ palette: defaults, issues: [] })
    cli('--init-theme')
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual(defaults)
    const overrides = JSON.stringify({
      files: { modified: '#FFEEDD', strikethroughDeleted: false },
      syntax: { enabled: false, keyword: '#CCDDEE' },
      folders: { bold: false, showDot: false, changed: '#BBCCDD' },
    })
    writeFileSync(path, overrides)
    cli('--init-theme')
    expect(readFileSync(path, 'utf8')).toBe(overrides)
    expect(cli('--check-theme')).toContain('Theme OK')
    const custom = loadTheme(path)
    expect(custom.issues).toEqual([])
    expect(custom.palette.files).toEqual({
      ...defaults.files,
      modified: '#ffeedd',
      strikethroughDeleted: false,
    })
    expect(custom.palette.folders).toEqual({
      ...defaults.folders,
      bold: false,
      showDot: false,
      changed: '#bbccdd',
    })
    expect(custom.palette.syntax).toEqual({ ...defaults.syntax, enabled: false, keyword: '#ccddee' })
    expect(custom.palette.diff).toEqual(defaults.diff)
    writeFileSync(
      path,
      '{"folders":{"changed":"#123456","dot":"bad","bold":"false"},"files":{"typo":true},"__proto__":{}}'
    )
    const invalid = loadTheme(path)
    expect(invalid.issues).toHaveLength(4)
    expect(invalid.palette.folders).toEqual({ ...defaults.folders, changed: '#123456' })
    expect(() => cli('--check-theme')).toThrow('folders.dot')
    writeFileSync(path, '{')
    expect(loadTheme(path)).toEqual({ palette: defaults, issues: ['Invalid JSON'] })
    expect(() => cli('--check-theme')).toThrow('Invalid JSON')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
