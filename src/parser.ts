import type { ColabEligibility, ColabSample, ColabSession, ColabSnapshot, HealthLevel } from './protocol'

export interface ParsedUsage {
  balance: number
  usageRate: number
  activeAssignments: number
}

export interface AcceleratorSpec {
  id: string
  apiKey: string
  label: string
  arch: string
  vram: string
  bandwidth: string
  bf16Tflops: string
  cliFlag: string
  rateMin: number
  rateMax: number
  noteEn: string
  noteZh: string
}

export interface ExpirationBatch {
  grantedAt: number
  expiresAt: number
  remainingCu: number
  daysLeft: number
}

export interface ExpirationEstimate {
  source: 'billing_day' | 'observed'
  rollingCapCu: number
  soonestExpiresAt: number
  soonestDaysLeft: number
  soonestCu: number
  batches: ExpirationBatch[]
}

export const DAY_MS = 24 * 60 * 60 * 1000
export const EXPIRATION_DAYS = 90

export const ACCELERATOR_SPECS: readonly AcceleratorSpec[] = [
  {
    id: 'H100',
    apiKey: 'H100',
    label: 'H100',
    arch: 'Hopper',
    vram: '80 GB HBM3',
    bandwidth: '3.35 TB/s',
    bf16Tflops: '989 TFLOPS',
    cliFlag: '--gpu H100',
    rateMin: 18.0,
    rateMax: 18.0,
    noteEn: 'Fastest training & benchmarks (usually Pro+)',
    noteZh: '极速重算力（多限 Pro+）'
  },
  {
    id: 'G4',
    apiKey: 'G4',
    label: 'G4 (RTX PRO 6000)',
    arch: 'Blackwell',
    vram: '96 GB GDDR7',
    bandwidth: '1.60 TB/s',
    bf16Tflops: '500 TFLOPS',
    cliFlag: '--gpu G4',
    rateMin: 8.9,
    rateMax: 9.0,
    noteEn: 'Largest VRAM (96 GB) + native FP4/FP8',
    noteZh: '显存最大（96 GB）+ 原生 FP4/FP8'
  },
  {
    id: 'A100-80',
    apiKey: 'A100',
    label: 'A100 (80GB)',
    arch: 'Ampere',
    vram: '80 GB HBM2e',
    bandwidth: '2.04 TB/s',
    bf16Tflops: '312 TFLOPS',
    cliFlag: '--gpu A100 --high-mem',
    rateMin: 6.8,
    rateMax: 12.8,
    noteEn: 'LLM fine-tuning & high-memory training',
    noteZh: '大模型微调经典主力'
  },
  {
    id: 'A100-40',
    apiKey: 'A100',
    label: 'A100 (40GB)',
    arch: 'Ampere',
    vram: '40 GB HBM2e',
    bandwidth: '1.56 TB/s',
    bf16Tflops: '312 TFLOPS',
    cliFlag: '--gpu A100',
    rateMin: 5.3,
    rateMax: 6.8,
    noteEn: 'Medium-scale training & evaluations',
    noteZh: '中型训练与评测'
  },
  {
    id: 'L4',
    apiKey: 'L4',
    label: 'L4',
    arch: 'Ada Lovelace',
    vram: '24 GB GDDR6',
    bandwidth: '300 GB/s',
    bf16Tflops: '121 TFLOPS',
    cliFlag: '--gpu L4',
    rateMin: 1.5,
    rateMax: 3.0,
    noteEn: 'Best value workhorse for video, ASR & LoRA',
    noteZh: '性价比主力（音视频 / ASR / LoRA）'
  },
  {
    id: 'T4',
    apiKey: 'T4',
    label: 'T4',
    arch: 'Turing',
    vram: '16 GB GDDR6',
    bandwidth: '320 GB/s',
    bf16Tflops: '65 TFLOPS (FP16)',
    cliFlag: '--gpu T4',
    rateMin: 1.0,
    rateMax: 1.3,
    noteEn: 'Lowest burn rate for lightweight inference',
    noteZh: '最省额度，适合轻量推理'
  },
  {
    id: 'TPU-V6E1',
    apiKey: 'V6E1',
    label: 'TPU v6e-1',
    arch: 'Trillium',
    vram: '32 GB HBM3',
    bandwidth: '1.64 TB/s',
    bf16Tflops: '918 TFLOPS',
    cliFlag: '--tpu V6E1',
    rateMin: 2.0,
    rateMax: 3.5,
    noteEn: 'Near-H100 BF16 speed for JAX / XLA',
    noteZh: 'JAX/XLA 算力直逼 H100'
  }
]

const BALANCE_RE = /Current balance:\s*([0-9]+(?:\.[0-9]+)?)\s*compute units/i
const RATE_RE = /Usage rate:\s*([0-9]+(?:\.[0-9]+)?)\s*\/hr/i
const ACTIVE_RE = /Active assignments:\s*([0-9]+)/i
const SESSION_LINE_RE = /^\[([^\]]+)\]\s+(\S+)\s+\|\s+(.+)$/
const LOG_TS_RE = /^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}:\d{2})/

export function parseUsageOutput(stdout: string): ParsedUsage | null {
  const balanceMatch = stdout.match(BALANCE_RE)
  const rateMatch = stdout.match(RATE_RE)
  const activeMatch = stdout.match(ACTIVE_RE)
  if (!balanceMatch || !rateMatch || !activeMatch) return null
  return {
    balance: Number.parseFloat(balanceMatch[1]),
    usageRate: Number.parseFloat(rateMatch[1]),
    activeAssignments: Number.parseInt(activeMatch[1], 10)
  }
}

export function parseSessionLines(stdout: string): ColabSession[] {
  const sessions: ColabSession[] = []
  for (const rawLine of stdout.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('[colab]')) continue
    const match = line.match(SESSION_LINE_RE)
    if (!match) continue
    const [, name, endpoint, rest] = match
    const kv = new Map<string, string>()
    for (const segment of rest.split('|')) {
      const idx = segment.indexOf(':')
      if (idx === -1) continue
      const key = segment.slice(0, idx).trim().toLowerCase()
      const value = segment.slice(idx + 1).trim()
      kv.set(key, value)
    }
    sessions.push({
      name: name.trim(),
      endpoint: endpoint.trim(),
      hardware: kv.get('hardware') ?? 'Unknown',
      shape: kv.get('shape') ?? 'Standard',
      variant: kv.get('variant') ?? 'DEFAULT',
      status: kv.get('status') ?? null,
      isOrphan: name.trim() === '?'
    })
  }
  return sessions
}

export function mergeSessions(
  serverSessions: readonly ColabSession[],
  statusSessions: readonly ColabSession[]
): ColabSession[] {
  const statusByEndpoint = new Map<string, ColabSession>()
  for (const s of statusSessions) {
    statusByEndpoint.set(s.endpoint, s)
  }
  const merged: ColabSession[] = []
  const seen = new Set<string>()
  for (const srv of serverSessions) {
    const st = statusByEndpoint.get(srv.endpoint)
    seen.add(srv.endpoint)
    merged.push({
      ...srv,
      name: srv.isOrphan && st ? st.name : srv.name,
      status: st?.status ?? srv.status ?? 'ACTIVE',
      isOrphan: srv.isOrphan && !st
    })
  }
  for (const st of statusSessions) {
    if (!seen.has(st.endpoint)) {
      merged.push(st)
    }
  }
  return merged
}

/**
 * Extracts accelerator eligibility and earliest observed positive-balance timestamp
 * from google-colab-cli's local debug log (`~/.config/colab-cli/colab.log`).
 */
export function parseColabLogMetadata(logText: string): {
  eligibility: ColabEligibility | null
  earliestObservedAt: number | null
} {
  let eligibility: ColabEligibility | null = null
  let earliestObservedAt: number | null = null
  let lastTs: number | null = null

  for (const rawLine of logText.split(/\r?\n/)) {
    const tsMatch = rawLine.match(LOG_TS_RE)
    if (tsMatch) {
      const parsed = Date.parse(`${tsMatch[1]}T${tsMatch[2]}`)
      if (Number.isFinite(parsed)) lastTs = parsed
    }

    const trimmed = rawLine.trim()
    if (!trimmed.startsWith('{') || !trimmed.includes('eligibleGpus')) continue
    try {
      const obj = JSON.parse(trimmed) as {
        currentBalance?: unknown
        eligibleGpus?: unknown
        ineligibleGpus?: unknown
        eligibleTpus?: unknown
      }
      const eligibleGpus = Array.isArray(obj.eligibleGpus)
        ? obj.eligibleGpus.filter((v): v is string => typeof v === 'string')
        : []
      const ineligibleGpus = Array.isArray(obj.ineligibleGpus)
        ? obj.ineligibleGpus.filter((v): v is string => typeof v === 'string')
        : []
      const eligibleTpus = Array.isArray(obj.eligibleTpus)
        ? obj.eligibleTpus.filter((v): v is string => typeof v === 'string')
        : []
      eligibility = { eligibleGpus, ineligibleGpus, eligibleTpus }

      if (
        typeof obj.currentBalance === 'number' &&
        obj.currentBalance > 0 &&
        lastTs !== null &&
        (earliestObservedAt === null || lastTs < earliestObservedAt)
      ) {
        earliestObservedAt = lastTs
      }
    } catch {
      // Ignore malformed JSON log lines
    }
  }

  return { eligibility, earliestObservedAt }
}

function getRecentGrantDates(nowMs: number, billingDay: number): number[] {
  const clampedDay = Math.max(1, Math.min(28, Math.floor(billingDay)))
  const now = new Date(nowMs)
  const year = now.getFullYear()
  const month = now.getMonth()
  const dates: number[] = []
  for (let offset = 0; offset <= 3; offset++) {
    const dt = new Date(year, month - offset, clampedDay, 0, 0, 0, 0)
    const ts = dt.getTime()
    if (ts <= nowMs && ts + EXPIRATION_DAYS * DAY_MS > nowMs) {
      dates.push(ts)
    }
  }
  return dates // newest first
}

/**
 * Estimates 90-day FIFO expiration batches from current balance.
 * Because Google Colab's API does not expose per-batch grant timestamps, we allocate
 * remaining balance newest-first so the oldest remaining batch is the soonest to expire.
 */
export function estimateExpiration(params: {
  balance: number | null
  monthlyCu: number
  billingDay: number
  earliestObservedAt: number | null
  nowMs?: number
}): ExpirationEstimate | null {
  const { balance, monthlyCu, billingDay, earliestObservedAt } = params
  const nowMs = params.nowMs ?? Date.now()
  if (balance === null || balance <= 0 || monthlyCu <= 0) return null

  const rollingCapCu = monthlyCu * 3
  const hasBillingDay = Number.isFinite(billingDay) && billingDay >= 1 && billingDay <= 28

  let grantDates: number[]
  let source: 'billing_day' | 'observed'
  if (hasBillingDay) {
    grantDates = getRecentGrantDates(nowMs, billingDay)
    source = 'billing_day'
  } else {
    const anchor = earliestObservedAt ?? nowMs
    const anchorDate = new Date(anchor)
    const rawDates = getRecentGrantDates(nowMs, anchorDate.getDate())
    // Do not fabricate grant batches earlier than our earliest observed positive-balance log
    const filtered = rawDates.filter((ts) => ts >= anchor - DAY_MS)
    grantDates = filtered.length > 0 ? filtered : rawDates.slice(0, 1)
    source = 'observed'
  }

  if (grantDates.length === 0) return null

  let remaining = Math.min(balance, Math.max(balance, rollingCapCu))
  const batches: ExpirationBatch[] = []
  for (const grantedAt of grantDates) {
    if (remaining <= 0.005) break
    const alloc = Math.min(monthlyCu, remaining)
    const expiresAt = grantedAt + EXPIRATION_DAYS * DAY_MS
    const daysLeft = Math.max(0, Math.ceil((expiresAt - nowMs) / DAY_MS))
    batches.push({
      grantedAt,
      expiresAt,
      remainingCu: Number(alloc.toFixed(2)),
      daysLeft
    })
    remaining -= alloc
  }

  if (remaining > 0.005 && batches.length > 0) {
    batches[0].remainingCu = Number((batches[0].remainingCu + remaining).toFixed(2))
  }

  batches.sort((a, b) => a.expiresAt - b.expiresAt)
  const soonest = batches[0]
  return {
    source,
    rollingCapCu,
    soonestExpiresAt: soonest.expiresAt,
    soonestDaysLeft: soonest.daysLeft,
    soonestCu: soonest.remainingCu,
    batches
  }
}

export function computeHealthLevel(
  state: Pick<
    ColabSnapshot,
    'status' | 'balance' | 'usageRate' | 'activeAssignments' | 'earliestObservedAt' | 'settings'
  >,
  nowMs?: number
): HealthLevel {
  if (state.status === 'error') return 'critical'
  if (state.balance === null) return 'unknown'
  if (state.balance < state.settings.lowBalanceThreshold) return 'critical'
  const rate = state.usageRate ?? 0
  const expiry = estimateExpiration({
    balance: state.balance,
    monthlyCu: state.settings.planMonthlyCu,
    billingDay: state.settings.billingDay,
    earliestObservedAt: state.earliestObservedAt,
    nowMs
  })
  if (rate >= 5 || (expiry && expiry.soonestDaysLeft <= 14)) return 'strained'
  if (rate > 0 || state.activeAssignments > 0) return 'busy'
  return 'ok'
}

export function formatShortDate(ms: number): string {
  const d = new Date(ms)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function shouldRecordSample(
  history: readonly ColabSample[],
  next: ColabSample,
  minIntervalMs = 10 * 60 * 1000
): boolean {
  if (history.length === 0) return true
  const prev = history[history.length - 1]
  if (Math.abs(prev.balance - next.balance) >= 0.01) return true
  if (Math.abs(prev.usageRate - next.usageRate) >= 0.01) return true
  if (prev.activeAssignments !== next.activeAssignments) return true
  return next.at - prev.at >= minIntervalMs
}

export function formatHours(hours: number): string {
  if (!Number.isFinite(hours) || hours < 0) return '--'
  if (hours >= 100) return `${Math.round(hours)}h`
  if (hours >= 1) return `${hours.toFixed(1)}h`
  const mins = Math.max(0, Math.round(hours * 60))
  return `${mins}m`
}

export function formatRateRange(balance: number, spec: AcceleratorSpec): string {
  if (balance <= 0) return '0h'
  const minH = balance / spec.rateMax
  const maxH = balance / spec.rateMin
  if (Math.abs(spec.rateMax - spec.rateMin) < 0.05) {
    return `~${formatHours(minH)}`
  }
  return `${formatHours(minH)}–${formatHours(maxH)}`
}

export function classifyError(stderrOrMessage: string): 'missing_cli' | 'auth' | 'command' {
  const lower = stderrOrMessage.toLowerCase()
  if (lower.includes('enoent') || lower.includes('not found') || lower.includes('未找到')) {
    return 'missing_cli'
  }
  if (
    lower.includes('401') ||
    lower.includes('403') ||
    lower.includes('unauth') ||
    lower.includes('token') ||
    lower.includes('credential') ||
    lower.includes('login') ||
    lower.includes('oauth')
  ) {
    return 'auth'
  }
  return 'command'
}
