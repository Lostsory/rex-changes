import { pollSnapshot } from './git.mjs'

self.onmessage = ({ data }: MessageEvent<{ dir: string; previous?: string }>) => {
  try {
    self.postMessage(pollSnapshot(data.dir, data.previous))
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) })
  }
}
