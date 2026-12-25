import { execFile } from 'node:child_process'
import { accessSync, constants } from 'node:fs'
import { fileURLToPath } from 'node:url'

export interface ListedPlugin {
  key: string
  status: string
  isDev: boolean
  panels: boolean
}

export function pluginKeyFromPath(filePath: string, pluginId: string): string | null {
  const parts = filePath.split(/[\\/]+/)
  for (let i = parts.length - 2; i >= 1; i -= 1) {
    const segment = parts[i] ?? ''
    const next = parts[i + 1] ?? ''
    if (
      parts[i - 1] === 'plugins' &&
      segment.endsWith(`.${pluginId}`) &&
      /^([0-9a-f]{16,}|current)$/i.test(next)
    ) {
      return segment
    }
  }
  return null
}

export function chooseOwnKey(
  candidates: readonly ListedPlugin[],
  pathKey: string | null,
  pluginId: string
): string | null {
  const usable = candidates.filter((c) => (c.status === 'running' || c.status === 'idle') && c.panels)
  if (pathKey && usable.some((c) => c.key === pathKey)) return pathKey
  if (usable.length === 1) return usable[0].key
  if (!pathKey) {
    const dev = usable.find((c) => c.isDev) ?? usable.find((c) => c.key === `local.${pluginId}`)
    if (dev) return dev.key
  }
  return usable[0]?.key ?? pathKey ?? null
}

function isExecutable(filePath: string): boolean {
  try {
    accessSync(filePath, constants.X_OK)
    return true
  } catch {
    return false
  }
}

function resolveOrcaCli(): string {
  const envCmd = process.env.ORCA_CLI_COMMAND?.trim()
  if (envCmd) return envCmd
  const macDefault = '/Applications/Orca.app/Contents/Resources/bin/orca'
  if (isExecutable(macDefault)) return macDefault
  return 'orca'
}

function runCli(bin: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { timeout: 10_000, maxBuffer: 512 * 1024 }, (err, stdout, stderr) => {
      if (err) {
        reject(new Error((stderr || stdout || err.message).trim()))
        return
      }
      resolve(stdout ?? '')
    })
  })
}

function parseListedPlugins(rawJson: string, pluginId: string): ListedPlugin[] {
  try {
    const parsed = JSON.parse(rawJson) as { result?: { plugins?: unknown } }
    const plugins = Array.isArray(parsed?.result?.plugins) ? parsed.result.plugins : []
    const out: ListedPlugin[] = []
    for (const entry of plugins) {
      const p = (entry ?? {}) as Record<string, unknown>
      const key = typeof p.pluginKey === 'string' ? p.pluginKey : ''
      if (!key.endsWith(`.${pluginId}`)) continue
      out.push({
        key,
        status: typeof p.status === 'string' ? p.status : '',
        isDev: p.isDev === true,
        panels: Array.isArray(p.panels) ? p.panels.length > 0 : true
      })
    }
    return out
  } catch {
    return []
  }
}

export async function openOwnPanel(
  pluginId: string,
  panelId: string,
  log: (msg: string) => void
): Promise<boolean> {
  const orcaBin = resolveOrcaCli()
  let pathKey: string | null = null
  try {
    pathKey = pluginKeyFromPath(fileURLToPath(import.meta.url), pluginId)
  } catch {
    pathKey = null
  }

  let targetKey = pathKey
  try {
    const listOut = await runCli(orcaBin, ['plugin', 'list', '--json'])
    const candidates = parseListedPlugins(listOut, pluginId)
    targetKey = chooseOwnKey(candidates, pathKey, pluginId)
  } catch (err) {
    log(`plugin list failed: ${String(err)}`)
  }

  if (!targetKey) targetKey = `local.${pluginId}`

  try {
    await runCli(orcaBin, ['plugin', 'open', targetKey, '--panel', panelId, '--json'])
    return true
  } catch (err) {
    log(`plugin open failed (${targetKey}): ${String(err)}`)
    return false
  }
}
