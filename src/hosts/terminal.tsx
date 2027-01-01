import {
  createCliRenderer,
  createClipboard,
  createHostClipboard,
  createRendererClipboardAdapter,
} from '@opentui/core'
import { createRoot } from '@opentui/react'
import { openRepository } from '../git/repository'
import { palette as c } from '../theme/theme'
import { Panel } from '../tui/panel'
import { localPreviewPreference } from './previewPreference'

async function openWebLink(url: string) {
  const rex = process.env.REX_BLOCK && Bun.which('rex')
  const command = rex ? [rex, 'open'] : [process.platform === 'darwin' ? 'open' : 'xdg-open']
  const child = Bun.spawn([...command, url], { stdin: 'ignore', stdout: 'ignore', stderr: 'ignore' })
  return (await child.exited) === 0
}

async function revealInFinder(path: string) {
  const child = Bun.spawn(['/usr/bin/open', '-R', path], {
    stdin: 'ignore', stdout: 'ignore', stderr: 'ignore',
  })
  return (await child.exited) === 0
}

export async function startPanel(directory?: string, initialPath?: string) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw Error('Open Changes inside a terminal.')
  const source = openRepository(directory, initialPath)
  const renderer = await createCliRenderer({
    useMouse: true,
    enableMouseMovement: true,
    consoleMode: 'disabled',
    useKittyKeyboard: { disambiguate: true },
    backgroundColor: c.ui.background,
    exitOnCtrlC: false,
  })
  let clipboard: ReturnType<typeof createClipboard> | undefined
  renderer.once('destroy', () => void clipboard?.dispose())
  createRoot(renderer).render(
    <Panel
      source={source}
      // Rex identifies a running panel by its process directory. Only move this child.
      onWorktreeChange={(path) => process.chdir(path)}
      openWebLink={openWebLink}
      revealInFinder={process.platform === 'darwin' ? revealInFinder : undefined}
      copyText={async (text) => {
        clipboard ??= createClipboard({
          host: createHostClipboard(),
          terminal: createRendererClipboardAdapter(renderer),
        })
        const { host, terminal } = await clipboard.writeText(text, { destination: 'best-available' })
        if (host.status === 'written') return 'copied'
        return terminal.status === 'attempted' ? 'sent' : 'failed'
      }}
      initialPath={initialPath}
      previewPreference={localPreviewPreference()}
      onClose={() => renderer.destroy()}
    />
  )
}
