import { useEffect, useRef, useState } from 'react'
import type { FileChange, ReviewSource } from '../core/review'
import { palette as c } from '../theme/theme'
import { clip } from './layout'

export function imageKind(file?: FileChange) {
  if (!file) return
  if (/\.svg$/i.test(file.path)) return 'svg'
  if (/\.(png|jpe?g|gif|webp|avif|tiff?)$/i.test(file.path)) return 'raster'
}

type Size = { width: number; height: number }
type Picture = { path: string; version: string; data: Buffer; info: string; bounds: Size }
type Failure = { path: string; error: string }

// Round up so a one-cell divider drag doesn't repeatedly decode the file.
// Estimate a high-DPI cell when the terminal doesn't report pixel dimensions.
export function previewBounds(pane: Size, terminal: Size, pixels?: Size | null): Size {
  const bucket = (n: number) => Math.min(2048, Math.max(1, Math.ceil(n / 256)) * 256)
  return {
    width: bucket((pane.width - 4) * ((pixels?.width || 0) / terminal.width || 20)),
    height: bucket((pane.height - 1) * ((pixels?.height || 0) / terminal.height || 40)),
  }
}

export async function prepareImage(bytes: Uint8Array, bounds: Size) {
  const { default: sharp } = await import('./raster')
  // Decode only the first frame. Bound both the input pixels and the terminal texture.
  const options = { limitInputPixels: 40_000_000, pages: 1 }
  let image = sharp(bytes, options)
  const metadata = await image.metadata()
  const { width, height } = metadata.autoOrient
  const format = metadata.format === 'heif' ? 'AVIF' : metadata.format.toUpperCase()
  const size =
    bytes.length >= 1048576
      ? (bytes.length / 1048576).toFixed(1) + ' MiB'
      : bytes.length >= 1024
      ? Math.round(bytes.length / 1024) + ' KiB'
      : bytes.length + ' B'
  const info = width + '×' + height + '  ·  ' + format + '  ·  ' + size
  // Rasterize small vector icons at preview resolution, keeping their original dimensions in the label.
  const longest = Math.max(width, height)
  const scale = Math.min(bounds.width / width, bounds.height / height)
  const density = metadata.format === 'svg'
    ? Math.max(72, Math.min(3000, Math.ceil(72 * Math.min(scale, 1024 / longest))))
    : 72
  if (density > 72) image = sharp(bytes, { ...options, density })
  image.autoOrient().resize({ ...bounds, fit: 'inside', withoutEnlargement: true })
  if (metadata.hasAlpha) {
    // Give transparent assets a neutral backdrop, including black strokes on dark themes.
    const tile = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><path fill="${c.ui.dim}" d="M0 0h32v32H0z"/><path fill="${c.ui.secondary}" d="M0 0h16v16H0zM16 16h16v16H16z"/></svg>`
    )
    const shortSide = Math.min(width, height) * Math.min(density / 72, scale)
    if (shortSide >= 33) image.composite([{ input: tile, tile: true, blend: 'dest-over' }])
    else image.flatten({ background: c.ui.dim })
  }
  const data = await image.png({ compressionLevel: 2 }).toBuffer()
  return { data, info, bounds }
}

export function useImagePreview(source: ReviewSource, file: FileChange | undefined, bounds: Size) {
  const [result, setResult] = useState<Picture | Failure>()
  const current = result?.path === file?.path ? result : undefined
  const pending = useRef(Promise.resolve())
  useEffect(() => {
    if (!file || !source.image) {
      setResult(undefined)
      return
    }
    let active = true
    const previous = current && 'version' in current &&
      current.bounds.width === bounds.width && current.bounds.height === bounds.height
      ? current.version : undefined
    // Native decodes cannot be cancelled. Skip superseded requests before reading
    // their bytes and let at most one full-sized image decode at a time.
    pending.current = pending.current
      .then(async () => {
        if (!active || !source.image) return
        const input = await source.image(file, previous)
        if (!active || !input) return
        const picture = await prepareImage(input.bytes, bounds)
        if (active) setResult({ ...picture, path: file.path, version: input.version })
      })
      .catch((error) => {
        if (active)
          setResult({
            path: file.path,
            error: error.message === 'Image exceeds 16 MiB' ? error.message : 'Image unavailable',
          })
      })
    return () => {
      active = false
    }
  }, [source, file, bounds.width, bounds.height])
  return current
}

export function ImagePreview({
  picture,
  width,
  height,
}: {
  picture?: Picture | Failure
  width: number
  height: number
}) {
  const [failed, setFailed] = useState<Buffer>()
  const message = !picture
    ? 'Loading image…'
    : 'error' in picture
    ? picture.error
    : 'Cannot display image'
  return (
    <box width={width} height={height} alignItems="center" justifyContent="center">
      {picture && 'data' in picture && failed !== picture.data ? (
        <image
          id="file-image"
          source={picture.data}
          width={Math.max(1, width - 4)}
          height={Math.max(1, height - 1)}
          fit="fit"
          protocol="auto"
          onError={() => setFailed(picture.data)}
        />
      ) : (
        <text fg={c.ui.secondary}>{clip(message, width - 2)}</text>
      )}
    </box>
  )
}
