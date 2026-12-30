import type { FileChange } from './review'

type LinkTarget =
  | { kind: 'file'; file: FileChange; fragment?: string }
  | { kind: 'folder'; path: string }
  | { kind: 'web'; url: string }
  | { kind: 'error'; message: string }

// Only resolve paths already in the working-tree snapshot. No filesystem lookup or URL loading.
export function resolveMarkdownLink(from: string, href: string, files: FileChange[]): LinkTarget {
  const invalid = { kind: 'error', message: 'Unsupported link' } as const
  try {
    if (/^https?:\/\//i.test(href)) {
      const url = new URL(href)
      if (url.username || url.password) return invalid
      return { kind: 'web', url: url.href }
    }
    const hash = href.indexOf('#')
    const fragment = hash < 0 ? undefined : decodeURIComponent(href.slice(hash + 1))
    const target = decodeURIComponent((hash < 0 ? href : href.slice(0, hash)).split('?')[0]!)
    if (/^(?:[a-z][\w+.-]*:|\/\/)|[\\\x00-\x1f]/i.test(target)) return invalid
    const parts = target.startsWith('/') ? [] : from.split('/').slice(0, target ? -1 : undefined)
    for (const segment of target.split('/')) {
      if (!segment || segment === '.') continue
      if (segment !== '..') parts.push(segment)
      else if (!parts.pop()) return { kind: 'error', message: 'Outside repository' }
    }
    const path = parts.join('/')
    const folder = path ? path + '/' : ''
    const file =
      files.find((f) => f.path === path) ??
      files.find(
        (f) => f.path.startsWith(folder) && /^readme\.(md|markdown)$/i.test(f.path.slice(folder.length))
      )
    if (file && file.code !== 'D') return { kind: 'file', file, fragment }
    if (!file && files.some((f) => f.path.startsWith(folder))) return { kind: 'folder', path: folder }
    return { kind: 'error', message: 'File not found' }
  } catch {
    return invalid
  }
}

export function headingSlug(title: string) {
  return title
    .trim()
    .normalize('NFC')
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}_ -]/gu, '')
    .replaceAll(' ', '-')
}
