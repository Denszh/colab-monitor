import type { AvailabilityRecord, ColabSession } from './protocol'

export interface LaunchTier {
  id: string
  apiKey: string
  label: string
  args: string[]
}

export const LAUNCH_TIERS: Record<string, LaunchTier> = {
  G4: { id: 'G4', apiKey: 'G4', label: 'G4 (96GB)', args: ['--gpu', 'G4'] },
  'A100-80': { id: 'A100-80', apiKey: 'A100', label: 'A100 80GB', args: ['--gpu', 'A100', '--high-mem'] },
  'A100-40': { id: 'A100-40', apiKey: 'A100', label: 'A100 40GB', args: ['--gpu', 'A100'] },
  L4: { id: 'L4', apiKey: 'L4', label: 'L4 (24GB)', args: ['--gpu', 'L4'] },
  T4: { id: 'T4', apiKey: 'T4', label: 'T4 (16GB)', args: ['--gpu', 'T4'] },
  H100: { id: 'H100', apiKey: 'H100', label: 'H100 (80GB)', args: ['--gpu', 'H100'] },
  'TPU-V6E1': { id: 'TPU-V6E1', apiKey: 'V6E1', label: 'TPU v6e-1', args: ['--tpu', 'V6E1'] },
  'TPU-V5E1': { id: 'TPU-V5E1', apiKey: 'V5E1', label: 'TPU v5e-1', args: ['--tpu', 'V5E1'] },
  CPU: { id: 'CPU', apiKey: 'NONE', label: 'CPU', args: [] }
}

export const FALLBACK_PRESETS: Record<string, string[]> = {
  'best-gpu': ['G4', 'A100-80', 'A100-40', 'L4', 'T4'],
  'big-vram': ['G4', 'A100-80', 'A100-40'],
  'value-gpu': ['L4', 'T4'],
  'g4-only': ['G4'],
  'a100-only': ['A100-80', 'A100-40']
}

export const MIN_WAITLIST_INTERVAL_SEC = 120
export const MAX_WAITLIST_ATTEMPTS = 20

export function clampWaitlistPolicy(
  intervalSec?: number,
  maxAttempts?: number
): { intervalSec: number; maxAttempts: number } {
  const safeInterval = Math.max(
    MIN_WAITLIST_INTERVAL_SEC,
    Math.min(3600, Math.floor(typeof intervalSec === 'number' ? intervalSec : 180))
  )
  const safeMax = Math.max(
    1,
    Math.min(MAX_WAITLIST_ATTEMPTS, Math.floor(typeof maxAttempts === 'number' ? maxAttempts : 12))
  )
  return { intervalSec: safeInterval, maxAttempts: safeMax }
}

export function filterEligibleTiers(
  tiers: readonly string[],
  ineligibleGpus: readonly string[] = []
): LaunchTier[] {
  const blocked = new Set(ineligibleGpus)
  const out: LaunchTier[] = []
  const seen = new Set<string>()
  for (const id of tiers) {
    if (seen.has(id)) continue
    const spec = LAUNCH_TIERS[id]
    if (!spec) continue
    if (blocked.has(spec.apiKey)) continue
    seen.add(id)
    out.push(spec)
  }
  return out
}

export type AllocErrorKind = 'entitlement' | 'capacity' | 'timeout' | 'auth' | 'other'

export function classifyAllocError(stderrOrMsg: string): AllocErrorKind {
  const lower = stderrOrMsg.toLowerCase()
  if (
    lower.includes('401') ||
    lower.includes('403') ||
    lower.includes('unauth') ||
    lower.includes('oauth') ||
    lower.includes('login')
  ) {
    return 'auth'
  }
  if (
    lower.includes('rejected accelerator') ||
    lower.includes('entitlement') ||
    lower.includes('http 400') ||
    lower.includes('status 400')
  ) {
    return 'entitlement'
  }
  if (lower.includes('timed out') || lower.includes('etimedout')) {
    return 'timeout'
  }
  if (
    lower.includes('502') ||
    lower.includes('503') ||
    lower.includes('504') ||
    lower.includes('412') ||
    lower.includes('precondition failed') ||
    lower.includes('too many active sessions') ||
    lower.includes('temporarily unavailable') ||
    lower.includes('capacity')
  ) {
    return 'capacity'
  }
  return 'other'
}

export function buildColabNotebookUrl(
  endpoint: string,
  host = 'https://colab.research.google.com'
): string {
  const cleanHost = host.replace(/\/+$/, '')
  const backendPath = `/tun/m/${endpoint}`
  return `${cleanHost}/notebooks/empty.ipynb?dbu=${encodeURIComponent(backendPath)}#datalabBackendUrl=${cleanHost}${backendPath}`
}

export interface HourlyAvailability {
  hour: number
  ok: number
  capacity: number
  total: number
  rate: number | null
}

export function summarizeAvailabilityByHour(
  records: readonly AvailabilityRecord[],
  tierFilter = 'ALL'
): HourlyAvailability[] {
  const buckets: HourlyAvailability[] = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    ok: 0,
    capacity: 0,
    total: 0,
    rate: null
  }))
  for (const r of records) {
    if (tierFilter !== 'ALL' && r.tier !== tierFilter) continue
    if (r.outcome === 'entitlement') continue
    const h = Math.max(0, Math.min(23, Math.floor(r.hour)))
    const b = buckets[h]
    b.total += 1
    if (r.outcome === 'ok') b.ok += 1
    else if (r.outcome === 'capacity') b.capacity += 1
  }
  for (const b of buckets) {
    b.rate = b.total > 0 ? b.ok / b.total : null
  }
  return buckets
}

export function updateIdleTracker(
  prevIdleMap: Record<string, number>,
  sessions: readonly ColabSession[],
  nowMs: number
): Record<string, number> {
  const next: Record<string, number> = {}
  for (const s of sessions) {
    const isBusy = String(s.status ?? '').toUpperCase().startsWith('BUSY')
    if (!isBusy) {
      next[s.endpoint] = typeof prevIdleMap[s.endpoint] === 'number' ? prevIdleMap[s.endpoint] : nowMs
    }
  }
  return next
}
