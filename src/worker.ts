import { execFile } from 'node:child_process'
import { accessSync, constants, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import { openOwnPanel } from './open-panel'
import {
  classifyError,
  computeHealthLevel,
  mergeSessions,
  parseColabLogMetadata,
  parseSessionLines,
  parseUsageOutput,
  shouldRecordSample
} from './parser'
import type { ColabEligibility, ColabSample, ColabSettings, ColabSnapshot } from './protocol'

const STORAGE_STATE_KEY = 'colab-monitor:state'
const STORAGE_HISTORY_KEY = 'colab-monitor:history'
const STORAGE_LOW_NOTIFIED_KEY = 'colab-monitor:low-notified'
const MAX_HISTORY_SAMPLES = 120
const DEFAULT_SETTINGS: ColabSettings = {
  language: 'auto',
  autoRefresh: true,
  refreshIntervalSec: 300,
  lowBalanceThreshold: 50,
  planMonthlyCu: 200,
  billingDay: 0,
  colabBinPath: ''
}

let pollTimer: ReturnType<typeof setInterval> | null = null
let activeRefresh: Promise<ColabSnapshot> | null = null
let currentState: ColabSnapshot = makeInitialState()
let lastLocale = 'en'
const disposables: Array<{ dispose(): void }> = []

function makeInitialState(): ColabSnapshot {
  return {
    status: 'idle',
    balance: null,
    usageRate: null,
    activeAssignments: 0,
    sessions: [],
    history: [],
    eligibility: null,
    earliestObservedAt: null,
    lastUpdated: null,
    error: null,
    errorKind: 'none',
    colabPath: null,
    refreshing: false,
    settings: { ...DEFAULT_SETTINGS }
  }
}

function effectiveLang(settings: ColabSettings): 'zh-CN' | 'en' {
  if (settings.language === 'zh-CN' || settings.language === 'en') {
    return settings.language
  }
  return lastLocale.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en'
}

function isExecutable(filePath: string): boolean {
  try {
    accessSync(filePath, constants.X_OK)
    return true
  } catch {
    return false
  }
}

function resolveColabBin(customPath: string): string | null {
  const trimmed = customPath.trim()
  if (trimmed) {
    const expanded = trimmed.startsWith('~/') ? join(homedir(), trimmed.slice(2)) : trimmed
    return isExecutable(expanded) ? expanded : null
  }
  const home = homedir()
  const candidates = [
    join(home, '.local/bin/colab'),
    join(home, '.local/share/geminidock/colab-mcp/.cli-venv/bin/colab'),
    '/opt/homebrew/bin/colab',
    '/usr/local/bin/colab'
  ]
  for (const c of candidates) {
    if (isExecutable(c)) return c
  }
  return null
}

function readLocalLogMetadata(): {
  eligibility: ColabEligibility | null
  earliestObservedAt: number | null
} {
  try {
    const logPath = join(homedir(), '.config/colab-cli/colab.log')
    const raw = readFileSync(logPath, 'utf8')
    return parseColabLogMetadata(raw)
  } catch {
    return { eligibility: null, earliestObservedAt: null }
  }
}

function buildEnv(): NodeJS.ProcessEnv {
  const home = homedir()
  const extraPaths = [
    join(home, '.local/bin'),
    '/opt/homebrew/bin',
    '/usr/local/bin',
    '/usr/bin',
    '/bin'
  ]
  const existing = process.env.PATH ?? ''
  return {
    ...process.env,
    PATH: [...extraPaths, existing].filter(Boolean).join(':'),
    NO_COLOR: '1'
  }
}

function execColab(
  binPath: string,
  args: string[],
  timeoutMs = 20_000
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(
      binPath,
      args,
      { env: buildEnv(), timeout: timeoutMs, maxBuffer: 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) {
          const detail = (stderr || stdout || error.message || 'Unknown error').trim()
          reject(new Error(detail))
          return
        }
        resolve({ stdout: stdout ?? '', stderr: stderr ?? '' })
      }
    )
  })
}

async function readSettings(orca: OrcaWorkerApi): Promise<ColabSettings> {
  try {
    const all = await orca.settings.get()
    const lang =
      all.language === 'en' || all.language === 'zh-CN' || all.language === 'auto'
        ? all.language
        : DEFAULT_SETTINGS.language
    return {
      language: lang,
      autoRefresh:
        typeof all.autoRefresh === 'boolean' ? all.autoRefresh : DEFAULT_SETTINGS.autoRefresh,
      refreshIntervalSec:
        typeof all.refreshIntervalSec === 'number' && all.refreshIntervalSec >= 30
          ? Math.floor(all.refreshIntervalSec)
          : DEFAULT_SETTINGS.refreshIntervalSec,
      lowBalanceThreshold:
        typeof all.lowBalanceThreshold === 'number' && all.lowBalanceThreshold >= 0
          ? all.lowBalanceThreshold
          : DEFAULT_SETTINGS.lowBalanceThreshold,
      planMonthlyCu:
        typeof all.planMonthlyCu === 'number' && all.planMonthlyCu >= 0
          ? Math.floor(all.planMonthlyCu)
          : DEFAULT_SETTINGS.planMonthlyCu,
      billingDay:
        typeof all.billingDay === 'number' && all.billingDay >= 0 && all.billingDay <= 28
          ? Math.floor(all.billingDay)
          : DEFAULT_SETTINGS.billingDay,
      colabBinPath:
        typeof all.colabBinPath === 'string' ? all.colabBinPath : DEFAULT_SETTINGS.colabBinPath
    }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

async function loadPersistedState(orca: OrcaWorkerApi): Promise<void> {
  const settings = await readSettings(orca)
  const storedHistory = await orca.storage.get(STORAGE_HISTORY_KEY)
  const storedState = await orca.storage.get(STORAGE_STATE_KEY)
  const history: ColabSample[] = Array.isArray(storedHistory)
    ? (storedHistory as unknown[]).filter(
        (item): item is ColabSample =>
          typeof item === 'object' &&
          item !== null &&
          typeof (item as ColabSample).at === 'number' &&
          typeof (item as ColabSample).balance === 'number' &&
          typeof (item as ColabSample).usageRate === 'number' &&
          typeof (item as ColabSample).activeAssignments === 'number'
      )
    : []

  const logMeta = readLocalLogMetadata()

  if (storedState && typeof storedState === 'object') {
    const s = storedState as Partial<ColabSnapshot>
    currentState = {
      ...makeInitialState(),
      ...s,
      eligibility: logMeta.eligibility ?? s.eligibility ?? null,
      earliestObservedAt: logMeta.earliestObservedAt ?? s.earliestObservedAt ?? null,
      history,
      settings,
      refreshing: false
    }
  } else {
    currentState = {
      ...makeInitialState(),
      eligibility: logMeta.eligibility,
      earliestObservedAt: logMeta.earliestObservedAt,
      history,
      settings
    }
  }
}

async function persistAndBroadcast(orca: OrcaWorkerApi, state: ColabSnapshot): Promise<void> {
  currentState = state
  try {
    const { history: _omitHistory, refreshing: _omitRefreshing, ...meta } = state
    await orca.storage.set(STORAGE_STATE_KEY, meta as unknown as Record<string, never>)
    await orca.storage.set(STORAGE_HISTORY_KEY, state.history as unknown as never[])
  } catch (err) {
    orca.log(`storage write failed: ${String(err)}`)
  }
  orca.panels.post('colab.state', state)
  await updateStatusBar(orca, state)
}

async function updateStatusBar(orca: OrcaWorkerApi, state: ColabSnapshot): Promise<void> {
  const zh = effectiveLang(state.settings) === 'zh-CN'
  try {
    if (state.status === 'error') {
      await orca.host.call('statusBar.update', {
        id: 'colab-usage',
        text: 'Colab !',
        icon: 'warning',
        tone: 'danger',
        tooltip: zh
          ? `Colab 监控异常：${state.error ?? '请检查登录或 CLI'}（点击打开面板）`
          : `Colab Monitor error: ${state.error ?? 'check auth or CLI'} (click to open)`
      })
      return
    }
    if (state.balance === null) {
      await orca.host.call('statusBar.update', {
        id: 'colab-usage',
        text: 'Colab --',
        icon: 'gauge',
        tone: 'neutral',
        tooltip: zh ? 'Colab 算力监控（点击打开面板）' : 'Colab Monitor — click to open'
      })
      return
    }

    const balText = state.balance >= 100 ? state.balance.toFixed(0) : state.balance.toFixed(1)
    const rate = state.usageRate ?? 0
    const level = computeHealthLevel(state)
    const low = state.balance < state.settings.lowBalanceThreshold

    if (rate > 0 || state.activeAssignments > 0) {
      const rateText = rate > 0 ? ` · ${rate.toFixed(1)}/h` : ''
      await orca.host.call('statusBar.update', {
        id: 'colab-usage',
        text: `Colab ${balText} CU${rateText}`,
        icon: 'zap',
        tone: level === 'critical' ? 'danger' : 'warning',
        tooltip: zh
          ? `计费中：${state.activeAssignments} 个活跃实例，${rate.toFixed(2)} CU/hr，余额 ${state.balance.toFixed(2)} CU（点击打开）`
          : `Burning: ${state.activeAssignments} active, ${rate.toFixed(2)} CU/hr, ${state.balance.toFixed(2)} CU left (click to open)`
      })
      return
    }

    await orca.host.call('statusBar.update', {
      id: 'colab-usage',
      text: `Colab ${balText} CU`,
      icon: 'gauge',
      tone: low ? 'danger' : level === 'strained' ? 'warning' : 'success',
      tooltip: zh
        ? `空闲：余额 ${state.balance.toFixed(2)} CU，活跃实例 0（点击打开）`
        : `Idle: ${state.balance.toFixed(2)} CU left, 0 active sessions (click to open)`
    })
  } catch (err) {
    orca.log(`statusBar.update skipped: ${String(err)}`)
  }
}

async function maybeNotifyLowBalance(
  orca: OrcaWorkerApi,
  balance: number,
  threshold: number,
  settings: ColabSettings
): Promise<void> {
  if (threshold <= 0) return
  const zh = effectiveLang(settings) === 'zh-CN'
  const already = (await orca.storage.get(STORAGE_LOW_NOTIFIED_KEY)) === true
  if (balance < threshold && !already) {
    await orca.storage.set(STORAGE_LOW_NOTIFIED_KEY, true)
    try {
      await orca.host.call('notifications.show', {
        title: zh ? 'Colab 算力余额偏低' : 'Colab Compute Units Low',
        body: zh
          ? `当前余额 ${balance.toFixed(2)} CU，低于预警阈值 ${threshold} CU。`
          : `Remaining balance ${balance.toFixed(2)} CU is below your ${threshold} CU threshold.`,
        tone: 'warning'
      })
    } catch (err) {
      orca.log(`notification skipped: ${String(err)}`)
    }
  } else if (balance >= threshold && already) {
    await orca.storage.set(STORAGE_LOW_NOTIFIED_KEY, false)
  }
}

async function runRefresh(orca: OrcaWorkerApi, silent = false): Promise<ColabSnapshot> {
  if (activeRefresh) return activeRefresh

  const task = (async (): Promise<ColabSnapshot> => {
    const settings = await readSettings(orca)
    const zh = effectiveLang(settings) === 'zh-CN'
    if (!silent) {
      currentState = { ...currentState, refreshing: true, settings }
      orca.panels.post('colab.state', currentState)
    }

    const binPath = resolveColabBin(settings.colabBinPath)
    if (!binPath) {
      const next: ColabSnapshot = {
        ...currentState,
        status: 'error',
        error: settings.colabBinPath
          ? zh
            ? `未找到可执行文件：${settings.colabBinPath}`
            : `Executable not found: ${settings.colabBinPath}`
          : zh
            ? '未找到 colab CLI，请先安装 google-colab-cli'
            : 'colab CLI not found — install google-colab-cli first',
        errorKind: 'missing_cli',
        colabPath: null,
        refreshing: false,
        settings
      }
      await persistAndBroadcast(orca, next)
      return next
    }

    try {
      const usageRes = await execColab(binPath, ['usage'])
      const usage = parseUsageOutput(usageRes.stdout)
      if (!usage) {
        throw new Error(`Unexpected colab usage output: ${usageRes.stdout.slice(0, 180)}`)
      }

      const [sessionsRes, statusRes] = await Promise.allSettled([
        execColab(binPath, ['sessions']),
        execColab(binPath, ['status'])
      ])

      const serverSessions =
        sessionsRes.status === 'fulfilled' ? parseSessionLines(sessionsRes.value.stdout) : []
      const localStatus =
        statusRes.status === 'fulfilled' ? parseSessionLines(statusRes.value.stdout) : []
      const sessions = mergeSessions(serverSessions, localStatus)
      const logMeta = readLocalLogMetadata()

      const now = Date.now()
      const sample: ColabSample = {
        at: now,
        balance: usage.balance,
        usageRate: usage.usageRate,
        activeAssignments: usage.activeAssignments
      }
      const prevHistory = currentState.history
      const history = shouldRecordSample(prevHistory, sample)
        ? [...prevHistory, sample].slice(-MAX_HISTORY_SAMPLES)
        : prevHistory

      const next: ColabSnapshot = {
        status: 'ok',
        balance: usage.balance,
        usageRate: usage.usageRate,
        activeAssignments: usage.activeAssignments,
        sessions,
        history,
        eligibility: logMeta.eligibility ?? currentState.eligibility,
        earliestObservedAt: logMeta.earliestObservedAt ?? currentState.earliestObservedAt,
        lastUpdated: now,
        error: null,
        errorKind: 'none',
        colabPath: binPath,
        refreshing: false,
        settings
      }

      await maybeNotifyLowBalance(orca, usage.balance, settings.lowBalanceThreshold, settings)
      await persistAndBroadcast(orca, next)
      return next
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      const kind = classifyError(msg)
      orca.log(`refresh failed (${kind}): ${msg}`)
      const next: ColabSnapshot = {
        ...currentState,
        status: 'error',
        error: msg.slice(0, 320),
        errorKind: kind,
        colabPath: binPath,
        refreshing: false,
        settings
      }
      await persistAndBroadcast(orca, next)
      return next
    } finally {
      activeRefresh = null
    }
  })()

  activeRefresh = task
  return task
}

function schedulePolling(orca: OrcaWorkerApi, settings: ColabSettings): void {
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
  if (!settings.autoRefresh) return
  const intervalMs = Math.max(30, settings.refreshIntervalSec) * 1000
  pollTimer = setInterval(() => {
    void runRefresh(orca, true)
  }, intervalMs)
}

async function stopTarget(orca: OrcaWorkerApi, target: string): Promise<ColabSnapshot> {
  const settings = await readSettings(orca)
  const binPath = resolveColabBin(settings.colabBinPath)
  if (!binPath) return runRefresh(orca, false)
  try {
    currentState = { ...currentState, refreshing: true }
    orca.panels.post('colab.state', currentState)
    await execColab(binPath, ['stop', '-s', target], 30_000)
    orca.log(`stopped session: ${target}`)
  } catch (err) {
    orca.log(`stop failed (${target}): ${String(err)}`)
  }
  return runRefresh(orca, false)
}

async function stopAllSessions(orca: OrcaWorkerApi): Promise<ColabSnapshot> {
  const settings = await readSettings(orca)
  const binPath = resolveColabBin(settings.colabBinPath)
  if (!binPath) return runRefresh(orca, false)
  try {
    currentState = { ...currentState, refreshing: true }
    orca.panels.post('colab.state', currentState)
    await execColab(binPath, ['stop', '--all'], 40_000)
    orca.log('stopped all active sessions')
  } catch (err) {
    orca.log(`stop --all failed: ${String(err)}`)
  }
  return runRefresh(orca, false)
}

export async function activate(orca: OrcaWorkerApi): Promise<void> {
  await loadPersistedState(orca)
  await updateStatusBar(orca, currentState)
  schedulePolling(orca, currentState.settings)

  orca.panels.handle('colab.getState', async (input) => {
    if (input?.locale) lastLocale = input.locale
    return currentState
  })
  orca.panels.handle('colab.refresh', async (input) => {
    if (input?.locale) lastLocale = input.locale
    return runRefresh(orca, Boolean(input?.silent))
  })
  orca.panels.handle('colab.stopSession', async ({ target }) => stopTarget(orca, target))
  orca.panels.handle('colab.stopAll', async () => stopAllSessions(orca))
  orca.panels.handle('colab.clearHistory', async () => {
    const next: ColabSnapshot = { ...currentState, history: [] }
    await persistAndBroadcast(orca, next)
    return next
  })
  orca.panels.handle('colab.updateSettings', async (patch) => {
    for (const [k, v] of Object.entries(patch ?? {})) {
      if (v !== undefined) {
        await orca.settings.set(k, v as never)
      }
    }
    const settings = await readSettings(orca)
    const next: ColabSnapshot = { ...currentState, settings }
    schedulePolling(orca, settings)
    await persistAndBroadcast(orca, next)
    return next
  })

  orca.commands.register('colab.show', async () => {
    void runRefresh(orca, true)
    const opened = await openOwnPanel('colab-monitor', 'colab-monitor', (m) => orca.log(m))
    return opened ? 'Colab Monitor opened' : 'Could not open Colab Monitor panel'
  })

  orca.commands.register('colab.refresh', async () => {
    const state = await runRefresh(orca, false)
    const zh = effectiveLang(state.settings) === 'zh-CN'
    if (state.status === 'error') {
      return zh
        ? `Colab 刷新失败：${state.error ?? '未知错误'}`
        : `Colab refresh failed: ${state.error ?? 'unknown error'}`
    }
    return zh
      ? `Colab 余额 ${state.balance?.toFixed(2) ?? '--'} CU | 速率 ${(state.usageRate ?? 0).toFixed(2)}/hr | 活跃实例 ${state.activeAssignments}`
      : `Colab ${state.balance?.toFixed(2) ?? '--'} CU | ${(state.usageRate ?? 0).toFixed(2)}/hr | ${state.activeAssignments} active`
  })

  orca.commands.register('colab.stopAll', async () => {
    const state = await stopAllSessions(orca)
    const zh = effectiveLang(state.settings) === 'zh-CN'
    return zh
      ? `已执行停止全部实例，当前活跃实例：${state.activeAssignments}`
      : `Stopped all sessions. Active remaining: ${state.activeAssignments}`
  })

  disposables.push(
    orca.settings.onDidChange(async () => {
      const settings = await readSettings(orca)
      currentState = { ...currentState, settings }
      schedulePolling(orca, settings)
      orca.panels.post('colab.state', currentState)
      await updateStatusBar(orca, currentState)
    })
  )

  void runRefresh(orca, true)
}

export function deactivate(): void {
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
  while (disposables.length > 0) {
    disposables.pop()?.dispose()
  }
}

export default activate
