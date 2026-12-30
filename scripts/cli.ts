#!/usr/bin/env bun
import {
  cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync,
  renameSync, rmSync, writeFileSync,
} from 'node:fs'
import { themeIssues } from '../src/theme/theme'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, resolve } from 'node:path'

const root = resolve(import.meta.dir, '..')
const data = process.env.XDG_DATA_HOME
const base = join(data && isAbsolute(data) ? data : join(homedir(), '.local/share'), 'rex-changes')
const app = join(base, 'app')
const runtime = join(app, 'bin', 'bun')
const bundled = process.env.REX_CHANGES_BUNDLE_BUN === '1' || process.execPath === runtime
const marker = '.rex-changes-install.json'
const start = '-- >>> rex-changes >>>'
const end = '-- <<< rex-changes <<<'
const binding = 'rex.bind("alt+cmd+g", "git_changes")'
const usage = 'Usage: rex-changes install [--no-shortcut] | update | doctor | uninstall | --demo | --version'

// Self-uninstall moves the app directory away before the final Rex check and reload.
function run(cmd: string[], cwd = homedir()) {
  const p = Bun.spawnSync(cmd, { cwd, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' })
  if (!p.success) throw Error(p.stderr.toString().trim() || p.stdout.toString().trim() || cmd.join(' ') + ' failed')
  return p.stdout.toString()
}

function check() {
  const info = JSON.parse(run(['rex', 'config', 'check', '--json']))
  return {
    path: resolve(info.path),
    registered: info.actions.some((a: { name: string }) => a.name === 'git_changes'),
  }
}

function luaString(path: string) {
  if (/[\x00-\x1f\x7f]/.test(path)) throw Error('Control characters in installation paths are unsupported')
  return JSON.stringify(path)
}

function configBlock(shortcut: boolean) {
  return ['\n' + start,
    'dofile(' + luaString(join(app, 'changes.lua')) + '){directory = ' + luaString(app) +
      ', bun = ' + luaString(bundled ? runtime : process.execPath) + (shortcut ? ', find = true, copy_location = true' : '') + '}',
    ...(shortcut ? [binding] : []), end, '',
  ].join('\n')
}

// Keep the old file usable until the complete replacement is on the same filesystem.
function replace(path: string, content: string, mode: number) {
  const tmp = path + '.rex-changes-' + crypto.randomUUID()
  writeFileSync(tmp, content, { flag: 'wx', mode })
  try {
    renameSync(tmp, path)
  } finally {
    rmSync(tmp, { force: true })
  }
}

type Receipt = { path: string; block: string; created: boolean; shortcut: boolean }

function installed(path: string, config: string): Receipt | undefined {
  if (!lstatSync(app, { throwIfNoEntry: false })) return
  if (lstatSync(app).isSymbolicLink() || !existsSync(join(app, marker)))
    throw Error('Refusing to replace an unmanaged directory: ' + app)
  const receipt: Receipt = JSON.parse(readFileSync(join(app, marker), 'utf8'))
  if (receipt.path !== path || !receipt.block?.startsWith('\n' + start + '\n') ||
      !receipt.block.endsWith('\n' + end + '\n') || config.split(receipt.block).length !== 2)
    throw Error('Rex config changed. Restore the managed block before updating or uninstalling.')
  return receipt
}

function install(command: string, noShortcut: boolean) {
  const remove = command === 'uninstall'
  if (!Bun.which('rex')) throw Error('Rex CLI not found. Run this command in a local Rex terminal.')
  if (!remove && !Bun.which('git')) throw Error('Git is required.')
  const info = check()
  const path = info.path
  const stat = lstatSync(path, { throwIfNoEntry: false })
  if (stat && !stat.isFile()) throw Error('Expected a regular Rex config file: ' + path)
  const original = stat ? readFileSync(path, 'utf8') : ''
  const previous = installed(path, original)
  if (!previous && (original.includes(start) || original.includes(end) || info.registered))
    throw Error('An existing Git Changes action was found. Remove the manual registration first.')
  if (!previous && remove) return console.log('Rex Changes is not installed.')
  if (!previous && command === 'update') throw Error('Run install first.')
  const map = JSON.parse(run(['rex', 'keymap', '--json']))
  if (resolve(map.config.path) !== path) throw Error('The Rex server and CLI use different config files.')
  const taken = map.bindings.some((b: { keys: string[]; action: string }) =>
    b.keys[0] === 'alt+cmd+g' && b.action !== 'git_changes')
  const shortcut = !noShortcut && !taken && (command !== 'update' || previous!.shortcut)
  const block = remove ? '' : configBlock(shortcut)
  const next = previous ? original.replace(previous.block, () => block) : original + block
  const created = previous?.created ?? !stat
  const receipt: Receipt = { path, block, created, shortcut }
  const mode = stat ? stat.mode & 0o777 : 0o600

  mkdirSync(base, { recursive: true, mode: 0o700 })
  const tmp = mkdtempSync(join(base, '.stage-'))
  const stage = join(tmp, 'new')
  const backup = join(tmp, 'old')
  let replaced = false
  let moved = false
  let wrote = false
  let restoring = false
  try {
    if (!remove) {
      mkdirSync(stage)
      // Bun 1.5 excludes bun.lock from package archives, even when explicitly listed.
      const lock = existsSync(join(root, 'bun.lock')) ? 'bun.lock' : 'runtime.lock'
      cpSync(join(root, lock), join(stage, 'bun.lock'))
      for (const name of ['package.json', 'LICENSE', 'panel.mjs', 'changes.lua', 'changes', 'install.sh', 'src', 'scripts/cli.ts', 'scripts/demo.sh', 'scripts/sounds.png'])
        cpSync(join(root, name), join(stage, name), { recursive: true })
      // Stage the verified runtime with the app so updates roll back both together.
      if (bundled) cpSync(process.execPath, join(stage, 'bin', 'bun'))
      run([process.execPath, 'install', '--production', '--frozen-lockfile', '--ignore-scripts'], stage)
      writeFileSync(join(stage, marker), JSON.stringify(receipt), { mode: 0o600 })
    }
    if ((stat ? readFileSync(path, 'utf8') !== original : existsSync(path)) ||
        !!previous !== existsSync(app)) throw Error('Installation changed while preparing. Retry.')
    if (previous) {
      renameSync(app, backup)
      moved = true
    }
    if (!remove) {
      renameSync(stage, app)
      replaced = true
    }
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
    if (next !== original) {
      if (stat) {
        const copy = path + '.rex-changes-' + crypto.randomUUID() + '.bak'
        writeFileSync(copy, original, { mode: 0o600, flag: 'wx' })
        console.log('Config backup:', copy)
      }
      if (remove && created && next === '') rmSync(path)
      else replace(path, next, mode)
      wrote = true
    }
    if (check().registered === remove) throw Error('Rex action verification failed.')
    run(['rex', 'config', 'reload'])
  } catch (error) {
    restoring = true
    if (replaced) renameSync(app, stage)
    if (moved) renameSync(backup, app)
    if (wrote) {
      if (stat) replace(path, original, mode)
      else rmSync(path, { force: true })
    }
    restoring = false
    if (wrote || moved || replaced) {
      try { run(['rex', 'config', 'reload']) }
      catch { console.warn('Files restored. Run rex config reload when the server is available.') }
    }
    throw error
  } finally {
    // Retain the old installation for manual recovery if a rollback itself was interrupted.
    if (restoring) console.warn('Recovery directory:', tmp)
    else rmSync(tmp, { recursive: true, force: true })
  }
  if (remove) return console.log('Removed Rex Changes. Personal preferences were kept.')
  console.log('Installed:', app)
  if (taken && !noShortcut) console.warn('Shortcut in use. Existing binding kept.')
  console.log(shortcut ? 'Open Git Changes with ⌥⌘G or rex do git_changes.' : 'Open with rex do git_changes.')
}

const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version

// Keep reports safe to paste into issues. Never print paths, raw Rex output or config values.
function doctor() {
  console.log('Rex Changes ' + version)
  function report(label: string, ok: boolean, value: string) {
    console.log((ok ? '✓ ' : '✗ ') + label.padEnd(16) + value)
    if (!ok) process.exitCode = 1
  }
  for (const [label, cmd] of [['Git', ['git', '--version']], ['Rex CLI', ['rex', 'version']]] as const) {
    let found
    try { found = run([...cmd]).split('\n')[0]?.match(/\d+\.\d+(?:\.\d+)?/)?.[0] } catch {}
    report(label, !!found, found ?? 'Unavailable')
  }
  report('Bun', Bun.semver.satisfies(Bun.version, '>=1.3.14'), Bun.version)
  report('Theme', !themeIssues.length, themeIssues.length ? 'Check theme.json' : 'OK')
  try {
    const info = check()
    report('Git Changes', info.registered, info.registered ? 'Registered' : 'Action missing')
    const map = JSON.parse(run(['rex', 'keymap', '--json']))
    const matches = resolve(map.config.path) === info.path
    report('Rex server', matches, matches ? 'Config matches' : 'Config mismatch')
    const bound = map.bindings.some((b: { keys: string[]; action: string }) =>
      b.keys[0] === 'alt+cmd+g' && b.action === 'git_changes')
    report('Shortcut', true, bound ? '⌥⌘G' : 'Not bound (optional)')
  } catch {
    report('Rex setup', false, 'Run rex config check in Rex')
  }
}

const [command, ...args] = process.argv.slice(2)
try {
  if (command === '--version') console.log(version)
  else if (command === 'doctor' && !args.length) doctor()
  else if (!command || command === '--help') console.log(usage)
  else if (command === '--demo') {
    const child = Bun.spawn(['sh', join(root, 'changes'), '--demo'], { stdio: ['inherit', 'inherit', 'inherit'] })
    process.exitCode = await child.exited
  } else if (['install', 'update', 'uninstall'].includes(command) &&
      (!args.length || (command === 'install' && args.length === 1 && args[0] === '--no-shortcut'))) {
    install(command, args.length > 0)
  } else throw Error(usage)
} catch (e) {
  console.error(e instanceof Error ? e.message : String(e))
  process.exitCode = 1
}
