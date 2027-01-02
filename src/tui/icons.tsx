import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { resolveImageRenderProtocol } from '@opentui/core'
import { useRenderer } from '@opentui/react'
import { createContext, useContext, useEffect, useReducer, useState } from 'react'
import { palette as c } from '../theme/theme'

const seti = join(homedir(), 'Library/Application Support/Zed/extensions/installed/seti-icons')
type Theme = {
  file_stems: Record<string, string>
  file_suffixes: Record<string, string>
  file_icons: Record<string, { path: string }>
}

function readTheme(): Theme | undefined {
  try {
    const config = JSON.parse(readFileSync(join(seti, 'icon_themes/seti.json'), 'utf8'))
    return config.themes.find((t: { appearance: string }) => t.appearance === 'dark')
  } catch {
    return undefined
  }
}

const theme = readTheme()
const stems = new Map(Object.entries(theme?.file_stems ?? {}))
const suffixes = new Map(Object.entries(theme?.file_suffixes ?? {}))
const fallback: Record<string, string> = {
  ts: 'typescript',
  tsx: 'react',
  jsx: 'react',
  js: 'javascript',
  json: 'json',
  jsonc: 'json',
  md: 'markdown',
  gitignore: 'git',
  swift: 'swift',
  kt: 'kotlin',
  py: 'python',
  rs: 'rust',
  sh: 'shell',
  css: 'css',
  html: 'html',
  c: 'c',
  cpp: 'cpp',
  h: 'c',
  svg: 'svg',
  lua: 'lua',
}

export function fileIcon(path: string): string {
  const name = basename(path)
  const exact = stems.get(name)
  if (exact) return exact
  if (/^(LICENSE|CONTRIBUTING)(\.|$)/i.test(name)) return 'license'
  if (/^README(\.|$)/i.test(name)) return 'info'
  if (/^makefile$/i.test(name)) return 'makefile'
  const lower = name.toLowerCase()
  for (let i = lower.indexOf('.'); i !== -1; i = lower.indexOf('.', i + 1)) {
    const icon = suffixes.get(lower.slice(i + 1))
    if (icon) return icon
  }
  const ext = lower.slice(lower.lastIndexOf('.') + 1)
  return Object.hasOwn(fallback, ext) ? fallback[ext]! : 'default'
}

// The Seti extension supplies files only. Draw the two outline folder states at the same scale.
function folderSvg(open: boolean, changed: boolean, background: string) {
  const outline =
    '<path d="M4 17.3V6.5A2.5 2.5 0 0 1 6.5 4H10l3 3h4.5A2.5 2.5 0 0 1 20 9.5v7.8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 17.3Z"/>'
  const flap =
    '<path fill="' +
    c.folders.openFill +
    '" d="M6.5 19.8l1.3-7.4a2 2 0 0 1 2-1.7H20v6.6a2.5 2.5 0 0 1-2.5 2.5Z"/>'
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="' +
    c.folders.outline +
    '" stroke-width="1.65" stroke-linejoin="round">' +
    outline +
    (open ? flap : '') +
    (changed
      ? `<circle cx="19.4" cy="19" r="3.65" fill="${c.folders.dot}" stroke="${background}" stroke-width="1.5"/>`
      : '') +
    '</svg>'
  )
}

// Read completed icons during render so a toggle never swaps an image for a
// left-aligned font glyph while waiting for a resolved promise.
const ready = new Map<string, Buffer | undefined>()
const pending = new Map<string, Promise<Buffer | undefined>>()
export function iconPng(name: string, background = c.ui.background) {
  const key = name + background
  if (ready.has(key)) return Promise.resolve(ready.get(key))
  const cached = pending.get(key)
  if (cached) return cached
  const image = renderIcon(name, background)
    .catch(() => undefined)
    .then((data) => {
      ready.set(key, data)
      pending.delete(key)
      return data
    })
  pending.set(key, image)
  return image
}
const actions = {
  refresh: '<path d="M20 10a8.2 8.2 0 1 0 0 4M20 4v6h-6"/>',
  help: '<circle cx="12" cy="12" r="8.2"/><path d="M9.7 9.65a2.38 2.38 0 0 1 4.65.7c0 1.85-2.35 1.95-2.35 3.25M12 16.45h.01"/>',
  columns: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M11 4v16"/>',
  rows: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 12h18"/>',
  expand: '<path d="M14 4h6v6m0-6-6.5 6.5M10 20H4v-6m0 6 6.5-6.5"/>',
  close: '<path d="m5.5 5.5 13 13m0-13-13 13"/>',
}
export type HeaderIcon = keyof typeof actions

async function renderIcon(variant: string, background: string) {
  const ignored = variant.endsWith(':ignored')
  const name = ignored ? variant.slice(0, -':ignored'.length) : variant
  const folder =
    name === 'folder' ||
    name === 'openFolder' ||
    name === 'folder:changed' ||
    name === 'openFolder:changed'
  const headerIcon = Object.hasOwn(actions, name) && actions[name as HeaderIcon]
  if (
    !folder &&
    !headerIcon &&
    (!/^[a-zA-Z0-9_-]+$/.test(name) || theme?.file_icons?.[name]?.path !== './icons/' + name + '.svg')
  )
    return
  const svg = headerIcon
    ? Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none"
        stroke="${
          background === c.ui.selection
            ? c.ui.accent
            : background === c.ui.header
            ? c.ui.text
            : c.ui.bright
        }" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
        ${headerIcon}
      </svg>`)
    : folder
    ? Buffer.from(folderSvg(name.startsWith('openFolder'), name.endsWith(':changed'), background))
    : await Bun.file(join(seti, 'icons', name + '.svg')).bytes()
  const { default: sharp } = await import('./raster')
  const size = folder || headerIcon ? 64 : 56
  const pad = (64 - size) / 2
  const image = sharp(svg, { density: 288 })
    .resize(size, size, { fit: 'contain', background })
    .extend({ top: pad, left: pad, right: pad, bottom: pad, background })
    .flatten({ background })
  // Blend toward the actual row background, preserving the file type's hue.
  if (ignored) {
    image.composite([{
      input: { create: { width: 64, height: 64, channels: 4, background: background + '80' } },
    }])
  }
  return image.png().toBuffer()
}

// Rex bundles the Seti glyphs in Symbols Nerd Font.
const glyphs: Record<string, [string, string]> = {
  refresh: ['↻', c.ui.text],
  help: ['?', c.ui.text],
  columns: ['◫', c.ui.text],
  rows: ['⬒', c.ui.text],
  expand: ['⤢', c.ui.text],
  close: ['×', c.ui.text],
  folder: ['\u{f0256}', c.ui.text],
  openFolder: ['\u{f0dcf}', c.ui.text],
  typescript: ['\ue628', c.fallbackIcons.typescript],
  react: ['\ue625', c.fallbackIcons.react],
  markdown: ['\ue609', c.fallbackIcons.markdown],
  javascript: ['\ue60c', c.fallbackIcons.javascript],
  info: ['\ue66a', c.fallbackIcons.info],
  json: ['\ue60b', c.fallbackIcons.json],
  makefile: ['\ue673', c.fallbackIcons.makefile],
  license: ['\ue60a', c.fallbackIcons.license],
  git: ['\ue702', c.fallbackIcons.git],
  swift: ['\ue699', c.fallbackIcons.swift],
  kotlin: ['\ue634', c.fallbackIcons.kotlin],
  python: ['\ue606', c.fallbackIcons.python],
  shell: ['\ue691', c.fallbackIcons.shell],
  rust: ['\ue68b', c.fallbackIcons.rust],
  default: ['\ue612', c.fallbackIcons.default],
}

// A new generation replaces only the Kitty image nodes. Keep the cached PNG
// sources and the surrounding tree, tabs, hover targets and scroll state.
export const GraphicIcons = createContext<number | false>(false)
export function useGraphicIcons() {
  const renderer = useRenderer()
  const [generation, redrawIcons] = useReducer((n: number) => n + 1, 1)
  const supportsImages = () =>
    resolveImageRenderProtocol('auto', renderer.capabilities, !!renderer.resolution) === 'kitty'
  const [enabled, setEnabled] = useState(supportsImages)
  useEffect(() => {
    const update = () => setEnabled(supportsImages())
    renderer.on('capabilities', update)
    update()
    return () => {
      renderer.off('capabilities', update)
    }
  }, [renderer])
  useEffect(() => {
    if (!enabled) return
    for (const bg of [c.ui.header, c.ui.buttonHover]) {
      for (const action of Object.keys(actions)) void iconPng(action, bg)
    }
    void iconPng('help', c.ui.selection)
    for (const bg of [c.ui.background, c.ui.hover, c.ui.selection]) {
      void iconPng('folder', bg)
      void iconPng('openFolder', bg)
      void iconPng('folder:ignored', bg)
      void iconPng('openFolder:ignored', bg)
      void iconPng('folder:changed', bg)
      void iconPng('openFolder:changed', bg)
    }
  }, [enabled])
  useEffect(() => {
    if (!enabled) return
    // A terminal can discard image data or placements while the computer is
    // asleep. A normal React render of an unchanged image sends nothing.
    const { clock } = renderer
    let pending: ReturnType<typeof clock.setTimeout> | undefined
    let heartbeat: ReturnType<typeof clock.setInterval> | undefined
    function schedule() {
      if (heartbeat === undefined) return
      if (pending !== undefined) clock.clearTimeout(pending)
      pending = clock.setTimeout(redrawIcons, 150)
    }
    function start() {
      if (heartbeat !== undefined) clock.clearInterval(heartbeat)
      let last = Date.now()
      heartbeat = clock.setInterval(() => {
        const now = Date.now()
        // Sleep need not produce a focus event if the pane stayed active.
        if (now - last > 5000) schedule()
        last = now
      }, 2000)
    }
    function blur() {
      if (pending !== undefined) clock.clearTimeout(pending)
      if (heartbeat !== undefined) clock.clearInterval(heartbeat)
      heartbeat = undefined
      pending = undefined
    }
    function focus() {
      start()
      schedule()
    }
    start()
    renderer.on('blur', blur)
    renderer.on('focus', focus)
    renderer.on('resize', schedule)
    return () => {
      blur()
      renderer.off('blur', blur)
      renderer.off('focus', focus)
      renderer.off('resize', schedule)
    }
  }, [enabled, renderer])
  return { graphics: enabled ? generation : false, redrawIcons } as const
}

export function Icon({ name: glyphName, background, ignored = false }: {
  name: string
  background: string
  ignored?: boolean
}) {
  const name = ignored ? glyphName + ':ignored' : glyphName
  const generation = useContext(GraphicIcons)
  const enabled = generation !== false
  const key = name + background
  const [last, setLast] = useState<{ name: string; data: Buffer }>()
  const [failed, setFailed] = useState<string>()
  const attempt = key + ':' + generation
  const loaded = ready.has(key)
  useEffect(() => {
    if (!enabled || loaded) return
    let active = true
    iconPng(name, background).then((data) => {
      if (active) {
        if (data) setLast({ name, data })
        else setFailed(attempt)
      }
    })
    return () => {
      active = false
    }
  }, [name, background, enabled, attempt, loaded])
  const changed = name.endsWith(':changed')
  const [glyph, color] = glyphs[changed ? glyphName.split(':')[0]! : glyphName] ?? glyphs.default!
  const muted = glyphName === 'folder' || glyphName === 'openFolder' ? c.folders.ignored : c.files.ignored
  const image = ready.get(key) ?? (last?.name === name ? last.data : undefined)
  if (enabled && !loaded && !image) return <box width={2} height={1} />
  return enabled && image && failed !== attempt ? (
    <image
      key={generation}
      source={image}
      fit="fill"
      protocol="kitty"
      width={2}
      height={1}
      onError={() => setFailed(attempt)}
    />
  ) : (
    <text
      width={2}
      height={1}
      selectable={false}
      fg={ignored ? muted : name === 'help' && background === c.ui.selection ? c.ui.accent : color}
    >
      {glyph}
      {changed && <span fg={c.folders.dot}>•</span>}
    </text>
  )
}
