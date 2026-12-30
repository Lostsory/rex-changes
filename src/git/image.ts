import { execFile } from 'node:child_process'
import { constants } from 'node:fs'
import { open, realpath } from 'node:fs/promises'
import { dirname, relative, resolve } from 'node:path'
import { promisify } from 'node:util'
import type { FileChange } from '../core/review'

const run = promisify(execFile)
const limit = 16 * 1024 * 1024
function checkSize(size: number) {
  if (size > limit) throw Error('Image exceeds 16 MiB')
}

// Skip reading and decoding the same bytes on every repository poll.
export async function readImage(dir: string, file: FileChange, previous?: string) {
  if (file.state === 'clean' || file.code === 'D') {
    async function git(...args: string[]) {
      const { stdout } = await run(
        'git',
        ['--no-pager', '--no-optional-locks', '--literal-pathspecs', ...args],
        {
          cwd: dir,
          encoding: 'buffer',
          maxBuffer: limit,
        }
      )
      return stdout
    }
    const entry =
      file.code === 'D'
        ? await git('ls-tree', '-z', 'HEAD', '--', file.path)
        : await git('ls-files', '--stage', '-z', '--', file.path)
    const version = /^100(?:644|755) (?:blob )?([a-f0-9]+)[ \t]/.exec(entry.toString())?.[1]
    if (!version) throw Error('Not a regular image')
    if (version === previous) return
    checkSize(Number(await git('cat-file', '-s', version)))
    return { version, bytes: await git('cat-file', 'blob', version) }
  }
  const name = resolve(dir, file.path)
  const parent = relative(await realpath(dir), await realpath(dirname(name)))
  if (parent === '..' || parent.startsWith('../')) throw Error('Outside repository')
  const handle = await open(name, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = await handle.stat({ bigint: true })
    if (!stat.isFile()) throw Error('Not a regular image')
    checkSize(Number(stat.size))
    const version = [stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(':')
    if (version === previous) return
    return { version, bytes: await handle.readFile() }
  } finally {
    await handle.close()
  }
}
