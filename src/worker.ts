import { execFile } from 'node:child_process'
import { accessSync, constants, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { OrcaWorkerApi } from 'orca/worker'
import {
  clampWaitlistPolicy,
  classifyAllocError,
  filterEligibleTiers,
  updateIdleTracker
} from './allocator'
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
import type {
  AvailabilityRecord,
  ColabEligibility,
  ColabSample,
  ColabSettings,
  ColabSnapshot,
  PendingClaim,
  WaitlistState
} from './protocol'

const STORAGE_STATE_KEY = 'colab-monitor:state'
const STORAGE_HISTORY_KEY = 'colab-monitor:history'
const STORAGE_AVAIL_KEY = 'colab-monitor:availability'
const STORAGE_LOW_NOTIFIED_KEY = 'colab-monitor:low-notified'
const MAX_HISTORY_SAMPLES = 120
const MAX_AVAILABILITY_RECORDS = 200

const DEFAULT_SETTINGS: ColabSettings = {
  language: 'auto',
  autoRefresh: true,
  refreshIntervalSec: 300,
  lowBalanceThreshold: 50,
  planMonthlyCu: 200,
  billingDay: 0,
  idleAlertMinutes: 15,
  waitlistIntervalSec: 180,
  waitlistAutoReleaseMin: 15,
  colabBinPath: ''
}

let pollTimer: ReturnType<typeof setInterval> | null = null
let waitlistTimer: ReturnType<typeof setTimeout> | null = null
let autoReleaseTimer: ReturnType<typeof setTimeout> | null = null
let activeRefresh: Promise<ColabSnapshot> | null = null
let activeLaunch: Promise<ColabSnapshot> | null = null
let currentState: ColabSnapshot = makeInitialState()
let lastLocale = 'en'
const idleNotifiedEndpoints = new Set<string>()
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
    waitlist: null,
    pendingClaim: null,
    availability: [],
    idleSinceByEndpoint: {},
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
      idleAlertMinutes:
        typeof all.idleAlertMinutes === 'number' && all.idleAlertMinutes >= 0
          ? Math.floor(all.idleAlertMinutes)
          : DEFAULT_SETTINGS.idleAlertMinutes,
      waitlistIntervalSec:
        typeof all.waitlistIntervalSec === 'number' && all.waitlistIntervalSec >= 120
          ? Math.floor(all.waitlistIntervalSec)
          : DEFAULT_SETTINGS.waitlistIntervalSec,
      waitlistAutoReleaseMin:
        typeof all.waitlistAutoReleaseMin === 'number' && all.waitlistAutoReleaseMin >= 0
          ? Math.floor(all.waitlistAutoReleaseMin)
          : DEFAULT_SETTINGS.waitlistAutoReleaseMin,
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
  const storedAvail = await orca.storage.get(STORAGE_AVAIL_KEY)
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

  const availability: AvailabilityRecord[] = Array.isArray(storedAvail)
    ? (storedAvail as unknown[]).filter(
        (item): item is AvailabilityRecord =>
          typeof item === 'object' &&
          item !== null &&
          typeof (item as AvailabilityRecord).at === 'number' &&
          typeof (item as AvailabilityRecord).hour === 'number' &&
          typeof (item as AvailabilityRecord).tier === 'string' &&
          typeof (item as AvailabilityRecord).outcome === 'string'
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
      availability,
      waitlist: null,
      pendingClaim: null,
      settings,
      refreshing: false
    }
  } else {
    currentState = {
      ...makeInitialState(),
      eligibility: logMeta.eligibility,
      earliestObservedAt: logMeta.earliestObservedAt,
      history,
      availability,
      settings
    }
  }
}

async function persistAndBroadcast(orca: OrcaWorkerApi, state: ColabSnapshot): Promise<void> {
  currentState = state
  try {
    const {
      history: _omitHistory,
      availability: _omitAvail,
      refreshing: _omitRefreshing,
      ...meta
    } = state
    await orca.storage.set(STORAGE_STATE_KEY, meta as unknown as Record<string, never>)
    await orca.storage.set(STORAGE_HISTORY_KEY, state.history as unknown as never[])
    await orca.storage.set(STORAGE_AVAIL_KEY, state.availability as unknown as never[])
  } catch (err) {
    orca.log(`storage write failed: ${String(err)}`)
  }
  orca.panels.post('colab.state', state)
  await updateStatusBar(orca, state)
}

async function updateStatusBar(orca: OrcaWorkerApi, state: ColabSnapshot): Promise<void> {
  const zh = effectiveLang(state.settings) === 'zh-CN'
  const clip = (s: string) => (s.length > 240 ? `${s.slice(0, 237)}...` : s)
  try {
    if (state.pendingClaim) {
      await orca.host.call('statusBar.update', {
        id: 'colab-usage',
        text: `Colab ${state.pendingClaim.hardware} Ready`,
        icon: 'rocket',
        tone: 'warning',
        tooltip: clip(
          zh
            ? `候补已抢到 ${state.pendingClaim.hardware} (${state.pendingClaim.sessionName})！点击打开面板认领，未认领将自动释放`
            : `Waitlist acquired ${state.pendingClaim.hardware} (${state.pendingClaim.sessionName})! Click to claim`
        )
      })
      return
    }
    if (state.waitlist?.active) {
      const w = state.waitlist
      await orca.host.call('statusBar.update', {
        id: 'colab-usage',
        text: `Colab Wait ${w.attempt}/${w.maxAttempts}`,
        icon: 'refresh',
        tone: 'accent',
        tooltip: clip(
          zh
            ? `GPU 候补排队中 (${w.tiers.join(' → ')})，第 ${w.attempt}/${w.maxAttempts} 次`
            : `Waitlist active (${w.tiers.join(' → ')}), attempt ${w.attempt}/${w.maxAttempts}`
        )
      })
      return
    }
    if (state.status === 'error') {
      await orca.host.call('statusBar.update', {
        id: 'colab-usage',
        text: 'Colab !',
        icon: 'warning',
        tone: 'danger',
        tooltip: clip(
          zh
            ? `Colab 监控异常：${state.error ?? '请检查登录或 CLI'}（点击打开面板）`
            : `Colab Monitor error: ${state.error ?? 'check auth or CLI'} (click to open)`
        )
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
        tooltip: clip(
          zh
            ? `计费中：${state.activeAssignments} 个活跃实例，${rate.toFixed(2)} CU/hr，余额 ${state.balance.toFixed(2)} CU（点击打开）`
            : `Burning: ${state.activeAssignments} active, ${rate.toFixed(2)} CU/hr, ${state.balance.toFixed(2)} CU left (click to open)`
        )
      })
      return
    }

    await orca.host.call('statusBar.update', {
      id: 'colab-usage',
      text: `Colab ${balText} CU`,
      icon: 'gauge',
      tone: low ? 'danger' : level === 'strained' ? 'warning' : 'success',
      tooltip: clip(
        zh
          ? `空闲：余额 ${state.balance.toFixed(2)} CU，活跃实例 0（点击打开）`
          : `Idle: ${state.balance.toFixed(2)} CU left, 0 active sessions (click to open)`
      )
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

async function checkIdleAlerts(
  orca: OrcaWorkerApi,
  sessions: readonly ColabSnapshot['sessions'][number][],
  idleSinceByEndpoint: Record<string, number>,
  settings: ColabSettings,
  nowMs: number
): Promise<void> {
  for (const ep of [...idleNotifiedEndpoints]) {
    if (!idleSinceByEndpoint[ep]) idleNotifiedEndpoints.delete(ep)
  }
  if (settings.idleAlertMinutes <= 0) return
  const thresholdMs = settings.idleAlertMinutes * 60_000
  const zh = effectiveLang(settings) === 'zh-CN'

  for (const s of sessions) {
    const since = idleSinceByEndpoint[s.endpoint]
    if (!since || idleNotifiedEndpoints.has(s.endpoint)) continue
    if (nowMs - since >= thresholdMs) {
      idleNotifiedEndpoints.add(s.endpoint)
      const mins = Math.round((nowMs - since) / 60_000)
      try {
        await orca.host.call('notifications.show', {
          title: zh ? 'Colab 实例闲置提醒' : 'Colab Idle Runtime Alert',
          body: zh
            ? `${s.name} (${s.hardware}) 已连续闲置 ${mins} 分钟，如不用请及时停止以免浪费 CU。`
            : `${s.name} (${s.hardware}) has been IDLE for ${mins} min. Stop it if unused to save CU.`,
          tone: 'warning'
        })
      } catch (err) {
        orca.log(`idle notification skipped: ${String(err)}`)
      }
    }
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
      const idleSinceByEndpoint = updateIdleTracker(currentState.idleSinceByEndpoint, sessions, now)

      let pendingClaim = currentState.pendingClaim
      if (pendingClaim) {
        const matched = sessions.find((s) => s.endpoint === pendingClaim?.endpoint)
        if (!matched || String(matched.status ?? '').toUpperCase().startsWith('BUSY')) {
          pendingClaim = null
          clearAutoReleaseTimer()
        }
      }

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
        ...currentState,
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
        pendingClaim,
        idleSinceByEndpoint,
        settings
      }

      await maybeNotifyLowBalance(orca, usage.balance, settings.lowBalanceThreshold, settings)
      await checkIdleAlerts(orca, sessions, idleSinceByEndpoint, settings, now)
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

function clearWaitlistTimer(): void {
  if (waitlistTimer) {
    clearTimeout(waitlistTimer)
    waitlistTimer = null
  }
}

function clearAutoReleaseTimer(): void {
  if (autoReleaseTimer) {
    clearTimeout(autoReleaseTimer)
    autoReleaseTimer = null
  }
}

function scheduleAutoRelease(orca: OrcaWorkerApi, claim: PendingClaim): void {
  clearAutoReleaseTimer()
  const delayMs = Math.max(60_000, claim.autoReleaseAt - Date.now())
  autoReleaseTimer = setTimeout(() => {
    void (async () => {
      autoReleaseTimer = null
      if (!currentState.pendingClaim || currentState.pendingClaim.endpoint !== claim.endpoint) return
      const fresh = await runRefresh(orca, true)
      const matched = fresh.sessions.find((s) => s.endpoint === claim.endpoint)
      if (!matched) {
        await persistAndBroadcast(orca, { ...fresh, pendingClaim: null })
        return
      }
      if (String(matched.status ?? '').toUpperCase().startsWith('BUSY')) {
        await persistAndBroadcast(orca, { ...fresh, pendingClaim: null })
        return
      }
      const binPath = resolveColabBin(fresh.settings.colabBinPath)
      if (binPath) {
        try {
          await execColab(binPath, ['stop', '-s', claim.sessionName], 30_000)
          const zh = effectiveLang(fresh.settings) === 'zh-CN'
          await orca.host.call('notifications.show', {
            title: zh ? '已自动释放未认领实例' : 'Auto-Released Unclaimed GPU',
            body: zh
              ? `${claim.sessionName} (${claim.hardware}) 长时间未认领且处于闲置状态，已自动停止以节省 CU。`
              : `${claim.sessionName} (${claim.hardware}) stayed unclaimed and idle, so it was stopped to save CU.`,
            tone: 'neutral'
          })
        } catch (err) {
          orca.log(`auto-release stop failed: ${String(err)}`)
        }
      }
      currentState = { ...currentState, pendingClaim: null }
      await runRefresh(orca, true)
    })()
  }, delayMs)
}

function appendAvailability(
  records: readonly AvailabilityRecord[],
  tier: string,
  outcome: AvailabilityRecord['outcome']
): AvailabilityRecord[] {
  const now = Date.now()
  const hour = new Date(now).getHours()
  return [...records, { at: now, hour, tier, outcome }].slice(-MAX_AVAILABILITY_RECORDS)
}

async function attemptLadderOnce(
  orca: OrcaWorkerApi,
  requestedTiers: readonly string[],
  sessionName: string,
  isWaitlist: boolean,
  attemptNum: number,
  maxAttempts: number,
  intervalSec: number
): Promise<{ acquired: boolean; fatalAuth: boolean; summary: string }> {
  const settings = await readSettings(orca)
  const zh = effectiveLang(settings) === 'zh-CN'
  const binPath = resolveColabBin(settings.colabBinPath)
  if (!binPath) {
    return {
      acquired: false,
      fatalAuth: true,
      summary: zh ? '未找到 colab CLI' : 'colab CLI not found'
    }
  }

  const eligible = filterEligibleTiers(requestedTiers, currentState.eligibility?.ineligibleGpus ?? [])
  if (eligible.length === 0) {
    return {
      acquired: false,
      fatalAuth: true,
      summary: zh ? '所选显卡均未授权' : 'No eligible GPUs in selection'
    }
  }

  const before = await runRefresh(orca, true)
  const beforeEndpoints = new Set(before.sessions.map((s) => s.endpoint))
  let availability = currentState.availability
  let lastSummary = zh ? '当前暂无可用容量' : 'No capacity available right now'

  for (const tier of eligible) {
    if (isWaitlist && !currentState.waitlist?.active) {
      return { acquired: false, fatalAuth: false, summary: zh ? '已取消候补' : 'Waitlist cancelled' }
    }

    currentState = {
      ...currentState,
      refreshing: true,
      waitlist: currentState.waitlist
        ? { ...currentState.waitlist, tryingTier: tier.id, attempt: attemptNum }
        : null
    }
    orca.panels.post('colab.state', currentState)

    try {
      await execColab(binPath, ['new', '-s', sessionName, ...tier.args], 45_000)
      availability = appendAvailability(availability, tier.id, 'ok')
      currentState = { ...currentState, availability, waitlist: null, refreshing: false }
      const fresh = await runRefresh(orca, true)
      const created =
        fresh.sessions.find((s) => !beforeEndpoints.has(s.endpoint)) ??
        fresh.sessions.find((s) => s.name === sessionName)

      if (isWaitlist && created && settings.waitlistAutoReleaseMin > 0) {
        const now = Date.now()
        const claim: PendingClaim = {
          sessionName: created.name,
          endpoint: created.endpoint,
          hardware: created.hardware,
          acquiredAt: now,
          autoReleaseAt: now + settings.waitlistAutoReleaseMin * 60_000
        }
        await persistAndBroadcast(orca, { ...fresh, pendingClaim: claim, waitlist: null })
        scheduleAutoRelease(orca, claim)
      } else {
        await persistAndBroadcast(orca, { ...fresh, waitlist: null })
      }

      try {
        await orca.host.call('notifications.show', {
          title: zh ? `已抢到 ${tier.label}！` : `${tier.label} Ready!`,
          body: zh
            ? `会话 ${created?.name ?? sessionName} 已就绪，可点击面板直接打开或停止。`
            : `Runtime ${created?.name ?? sessionName} is running. Open or stop it from Colab Monitor.`,
          tone: 'success'
        })
      } catch (err) {
        orca.log(`ready notification skipped: ${String(err)}`)
      }

      return {
        acquired: true,
        fatalAuth: false,
        summary: zh ? `已启动 ${tier.label}` : `Launched ${tier.label}`
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      const kind = classifyAllocError(msg)

      if (kind === 'auth') {
        availability = appendAvailability(availability, tier.id, 'error')
        currentState = { ...currentState, availability, refreshing: false }
        return {
          acquired: false,
          fatalAuth: true,
          summary: zh ? 'OAuth 授权失效，请先运行 colab whoami' : 'OAuth expired — run colab whoami'
        }
      }

      if (kind === 'timeout') {
        // Check if backend actually created the VM before trying next tier
        const afterTimeout = await runRefresh(orca, true)
        const leaked = afterTimeout.sessions.find((s) => !beforeEndpoints.has(s.endpoint))
        if (leaked) {
          availability = appendAvailability(availability, tier.id, 'ok')
          await persistAndBroadcast(orca, { ...afterTimeout, availability, waitlist: null })
          return {
            acquired: true,
            fatalAuth: false,
            summary: zh ? `已启动 ${leaked.hardware}` : `Launched ${leaked.hardware}`
          }
        }
        availability = appendAvailability(availability, tier.id, 'capacity')
        lastSummary = zh ? `${tier.label} 分配超时，已跳过` : `${tier.label} timed out`
        continue
      }

      if (kind === 'entitlement') {
        availability = appendAvailability(availability, tier.id, 'entitlement')
        lastSummary = zh ? `${tier.label} 未授权` : `${tier.label} not entitled`
        continue
      }

      if (kind === 'capacity') {
        availability = appendAvailability(availability, tier.id, 'capacity')
        lastSummary = zh ? `${tier.label} 暂无余量` : `${tier.label} at capacity`
        continue
      }

      availability = appendAvailability(availability, tier.id, 'error')
      lastSummary = msg.slice(0, 140)
    }
  }

  const nextWaitlist: WaitlistState | null = isWaitlist
    ? {
        active: attemptNum < maxAttempts,
        tiers: [...requestedTiers],
        sessionName,
        attempt: attemptNum,
        maxAttempts,
        intervalSec,
        nextRetryAt: attemptNum < maxAttempts ? Date.now() + intervalSec * 1000 : null,
        lastAttemptAt: Date.now(),
        lastMessage: lastSummary,
        tryingTier: null
      }
    : null

  await persistAndBroadcast(orca, {
    ...currentState,
    availability,
    waitlist: nextWaitlist,
    refreshing: false
  })

  return { acquired: false, fatalAuth: false, summary: lastSummary }
}

function scheduleWaitlistRetry(orca: OrcaWorkerApi): void {
  clearWaitlistTimer()
  const w = currentState.waitlist
  if (!w || !w.active || !w.nextRetryAt) return
  const delay = Math.max(5_000, w.nextRetryAt - Date.now())
  waitlistTimer = setTimeout(() => {
    void (async () => {
      waitlistTimer = null
      const cur = currentState.waitlist
      if (!cur || !cur.active) return
      const nextAttempt = cur.attempt + 1
      const res = await attemptLadderOnce(
        orca,
        cur.tiers,
        cur.sessionName,
        true,
        nextAttempt,
        cur.maxAttempts,
        cur.intervalSec
      )
      if (!res.acquired && !res.fatalAuth && currentState.waitlist?.active) {
        scheduleWaitlistRetry(orca)
      } else if (res.fatalAuth && currentState.waitlist) {
        await persistAndBroadcast(orca, {
          ...currentState,
          waitlist: { ...currentState.waitlist, active: false, nextRetryAt: null, lastMessage: res.summary }
        })
      }
    })()
  }, delay)
}

async function handleLaunch(
  orca: OrcaWorkerApi,
  input: {
    tiers: string[]
    sessionName?: string
    mode: 'once' | 'waitlist'
    intervalSec?: number
    maxAttempts?: number
  }
): Promise<ColabSnapshot> {
  if (activeLaunch) return activeLaunch

  const task = (async (): Promise<ColabSnapshot> => {
    clearWaitlistTimer()
    const settings = await readSettings(orca)
    const sessionName =
      input.sessionName?.trim() ||
      `gpu-${new Date().toISOString().slice(11, 19).replaceAll(':', '')}`
    const policy = clampWaitlistPolicy(
      input.intervalSec ?? settings.waitlistIntervalSec,
      input.maxAttempts ?? 12
    )
    const isWaitlist = input.mode === 'waitlist'

    if (isWaitlist) {
      currentState = {
        ...currentState,
        waitlist: {
          active: true,
          tiers: [...input.tiers],
          sessionName,
          attempt: 1,
          maxAttempts: policy.maxAttempts,
          intervalSec: policy.intervalSec,
          nextRetryAt: null,
          lastAttemptAt: Date.now(),
          lastMessage: null,
          tryingTier: input.tiers[0] ?? null
        }
      }
      await persistAndBroadcast(orca, currentState)
    }

    const res = await attemptLadderOnce(
      orca,
      input.tiers,
      sessionName,
      isWaitlist,
      1,
      policy.maxAttempts,
      policy.intervalSec
    )

    if (isWaitlist && !res.acquired && !res.fatalAuth && currentState.waitlist?.active) {
      scheduleWaitlistRetry(orca)
    } else if (res.fatalAuth) {
      await persistAndBroadcast(orca, {
        ...currentState,
        waitlist: null,
        error: res.summary,
        status: 'error',
        errorKind: classifyError(res.summary)
      })
    }
    return currentState
  })()

  activeLaunch = task
  try {
    return await task
  } finally {
    activeLaunch = null
  }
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
    if (
      currentState.pendingClaim &&
      (currentState.pendingClaim.sessionName === target ||
        currentState.pendingClaim.endpoint === target)
    ) {
      clearAutoReleaseTimer()
      currentState = { ...currentState, pendingClaim: null }
    }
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
    currentState = { ...currentState, refreshing: true, pendingClaim: null }
    clearAutoReleaseTimer()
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
  orca.panels.handle('colab.launch', async (input) => handleLaunch(orca, input))
  orca.panels.handle('colab.cancelWaitlist', async () => {
    clearWaitlistTimer()
    const next: ColabSnapshot = { ...currentState, waitlist: null, refreshing: false }
    await persistAndBroadcast(orca, next)
    return next
  })
  orca.panels.handle('colab.claimSession', async ({ endpoint }) => {
    if (currentState.pendingClaim?.endpoint === endpoint || !endpoint) {
      clearAutoReleaseTimer()
      const next: ColabSnapshot = { ...currentState, pendingClaim: null }
      await persistAndBroadcast(orca, next)
      return next
    }
    return currentState
  })
  orca.panels.handle('colab.clearAvailability', async () => {
    const next: ColabSnapshot = { ...currentState, availability: [] }
    await persistAndBroadcast(orca, next)
    return next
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

  orca.commands.register('colab.cancelWaitlist', async () => {
    clearWaitlistTimer()
    await persistAndBroadcast(orca, { ...currentState, waitlist: null, refreshing: false })
    return effectiveLang(currentState.settings) === 'zh-CN'
      ? '已取消 GPU 候补排队'
      : 'GPU waitlist cancelled'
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
  clearWaitlistTimer()
  clearAutoReleaseTimer()
  while (disposables.length > 0) {
    disposables.pop()?.dispose()
  }
}

export default activate
