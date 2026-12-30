import { useEffect, useState } from 'react'
import type { FileChange, ReviewSource } from '../core/review'
import { palette as c } from '../theme/theme'
import { clip } from './layout'

export function imageKind(file?: FileChange) {
  if (!file) return
  if (/\.svg$/i.test(file.path)) return 'svg'
  if (/\.(png|jpe?g|gif|webp|avif|tiff?)$/i.test(file.path)) return 'raster'
}

type Picture = { path: string; version: string; data: Buffer; info: string }
type Failure = { path: string; error: string }

async function prepare(bytes: Uint8Array) {
  const { default: sharp } = await import('sharp')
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
  const density =
    metadata.format === 'svg' && longest < 1024 ? Math.min(3000, Math.ceil((72 * 1024) / longest)) : 72
  if (density > 72) image = sharp(bytes, { ...options, density })
  image.autoOrient().resize({ width: 2048, height: 2048, fit: 'inside', withoutEnlargement: true })
  if (metadata.hasAlpha) {
    // Give transparent assets a neutral backdrop, including black strokes on dark themes.
    const tile = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><path fill="${c.ui.dim}" d="M0 0h32v32H0z"/><path fill="${c.ui.secondary}" d="M0 0h16v16H0zM16 16h16v16H16z"/></svg>`
    )
    const shortSide = Math.min(width, height) * Math.min(density / 72, 2048 / longest)
    if (shortSide >= 33) image.composite([{ input: tile, tile: true, blend: 'dest-over' }])
    else image.flatten({ background: c.ui.dim })
  }
  const data = await image.png({ compressionLevel: 2 }).toBuffer()
  return { data, info }
}

export function useImagePreview(source: ReviewSource, file?: FileChange) {
  const [result, setResult] = useState<Picture | Failure>()
  const current = result?.path === file?.path ? result : undefined
  useEffect(() => {
    if (!file || !source.image) {
      setResult(undefined)
      return
    }
    let active = true
    const previous = current && 'version' in current ? current.version : undefined
    source
      .image(file, previous)
      .then(async (input) => {
        if (!active || !input) return
        const picture = await prepare(input.bytes)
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
  }, [source, file])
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
