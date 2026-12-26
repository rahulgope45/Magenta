// Puts the built app into the user's own folders, or takes it out again: npm run install-app, npm run uninstall-app.
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join } from 'node:path'

/** Where each file goes. */
export type Places = { app: string, agent: string, icon: string, entry: string }
type Built = Omit<Places, 'entry'>

/** In the menu entry, so that nothing is replaced or removed that came from elsewhere. */
const OURS = 'X-Magenta-Installed=true'

export function places(home: string, data = ''): Places {
  const share = isAbsolute(data) ? data : join(home, '.local/share')
  return {
    app: join(home, '.local/bin/magenta'),
    agent: join(home, '.local/bin/magenta-mcp'),
    icon: join(share, 'icons/hicolor/scalable/apps/magenta.svg'),
    // The window calls itself "magenta". With the same name here, the desktop knows that they belong together.
    entry: join(share, 'applications/magenta.desktop'),
  }
}

/** The whole path, because a desktop does not always look in ~/.local/bin. */
export function menuEntry(to: Places): string {
  const text = (value: string) => value.replaceAll('\\', '\\\\')
  const argument = (value: string) => `"${value.replace(/["`$\\]/g, '\\$&').replaceAll('%', '%%')}"`
  return `[Desktop Entry]
Type=Application
Name=Magenta
GenericName=Design App
Comment=Draw together with your coding agent
Exec=${text(argument(to.app))}
TryExec=${text(to.app)}
Icon=magenta
Categories=Graphics;
Keywords=design;draw;ui;agent;
StartupWMClass=magenta
SingleMainWindow=true
${OURS}
`
}

const isOurs = (to: Places) => existsSync(to.entry) && readFileSync(to.entry, 'utf8').split('\n').includes(OURS)

/** Next to the old file and then in its place, because a program that runs cannot be written to. */
function put(path: string, write: (path: string) => void) {
  mkdirSync(dirname(path), { recursive: true })
  const next = `${path}.new`
  write(next)
  renameSync(next, path)
}

export function install(built: Built, to: Places): void {
  const missing = Object.values(built).find((path) => !existsSync(path))
  if (missing) throw new Error(`${missing} is missing. Run npm run install-app, which builds it first.`)
  const taken = isOurs(to) ? undefined : Object.values(to).find((path) => existsSync(path))
  if (taken) throw new Error(`${taken} is already there, and Magenta did not install it. Move it away and try again.`)
  // First, so that the rest is known to be ours if this is cut off.
  put(to.entry, (path) => writeFileSync(path, menuEntry(to)))
  put(to.icon, (path) => copyFileSync(built.icon, path))
  for (const program of ['app', 'agent'] as const) {
    put(to[program], (path) => { copyFileSync(built[program], path); chmodSync(path, 0o755) })
  }
}

/** The files that it removed: none if Magenta was not installed this way. */
export function uninstall(to: Places): string[] {
  if (!isOurs(to)) return []
  const removed = [to.app, to.agent, to.icon, to.entry].filter((path) => existsSync(path))
  for (const path of removed) rmSync(path)
  return removed
}

if (import.meta.main) {
  const project = dirname(import.meta.dirname)
  const to = places(homedir(), process.env.XDG_DATA_HOME)
  try {
    if (process.argv[2] === '--remove') {
      const removed = uninstall(to)
      console.log(removed.length ? `Removed:\n  ${removed.join('\n  ')}\nYour designs are still there.` : 'Magenta is not installed.')
    } else {
      install({
        app: join(project, 'target/release/magenta'),
        agent: join(project, 'target/release/magenta-mcp'),
        icon: join(project, 'assets/icon/magenta.svg'),
      }, to)
      console.log(`Magenta is in your app menu. If it is open, close it and open it again to get this version.

To let Claude Code draw in it, run this once:
  claude mcp add --transport stdio --scope user magenta -- "${to.agent}"`)
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  }
}
