import { createCliRenderer } from '@opentui/core'
import { createRoot } from '@opentui/react'
import { openRepository } from '../git/repository'
import { palette as c } from '../theme/theme'
import { Panel } from '../tui/panel'
import { localPreviewPreference } from './previewPreference'

export async function startPanel(directory?: string, initialPath?: string) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw Error('Open Changes inside a terminal.')
  const source = openRepository(directory)
  const renderer = await createCliRenderer({
    useMouse: true,
    enableMouseMovement: true,
    consoleMode: 'disabled',
    useKittyKeyboard: null,
    backgroundColor: c.ui.background,
    exitOnCtrlC: true,
  })
  createRoot(renderer).render(
    <Panel
      source={source}
      initialPath={initialPath}
      previewPreference={localPreviewPreference()}
      onClose={() => renderer.destroy()}
    />
  )
}
