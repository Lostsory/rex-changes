import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'
import defaults from './theme.default.json'

const xdg = process.env.XDG_CONFIG_HOME
const configDir = xdg && isAbsolute(xdg) ? xdg : join(homedir(), '.config')
export const themePath = join(configDir, 'rex-changes', 'theme.json')

type Theme = typeof defaults
type LoadedTheme = { palette: Theme; issues: string[] }

function isObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

// Only accept known fields. Color values also go into the inline SVG icons.
export function loadTheme(path = themePath): LoadedTheme {
  const palette = structuredClone(defaults)
  const issues: string[] = []
  let input: unknown
  try {
    input = JSON.parse(readFileSync(path, 'utf8'))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT')
      issues.push(error instanceof SyntaxError ? 'Invalid JSON' : 'Cannot read theme')
    return { palette, issues }
  }
  if (!isObject(input)) return { palette, issues: ['Expected a JSON object'] }

  for (const [group, fields] of Object.entries(input)) {
    if (!Object.hasOwn(palette, group) || !isObject(fields)) {
      issues.push('Invalid group: ' + group)
      continue
    }
    const target: Record<string, string | boolean> = palette[group as keyof Theme]
    for (const [key, value] of Object.entries(fields)) {
      const label = group + '.' + key
      if (!Object.hasOwn(target, key)) issues.push('Unknown field: ' + label)
      else if (typeof target[key] === 'boolean') {
        if (typeof value === 'boolean') target[key] = value
        else issues.push(label + ' expects true or false')
      } else if (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)) {
        target[key] = value.toLowerCase()
      } else issues.push(label + ' expects #RRGGBB')
    }
  }
  return { palette, issues }
}

export const { palette, issues: themeIssues } = loadTheme()

if (import.meta.main) {
  if (process.argv[2] === '--init-theme') {
    mkdirSync(dirname(themePath), { recursive: true })
    try {
      writeFileSync(themePath, JSON.stringify(defaults, null, 2) + '\n', { flag: 'wx' })
      console.log('Created', themePath)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      console.log('Kept existing file', themePath)
    }
  } else {
    console.log(themePath)
    if (themeIssues.length) {
      for (const issue of themeIssues) console.error(JSON.stringify(issue))
      process.exitCode = 1
    } else console.log(existsSync(themePath) ? 'Theme OK' : 'Using built-in theme')
  }
}
