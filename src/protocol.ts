// Shared panel <-> worker contract for Colab Monitor.

export type HealthLevel = 'ok' | 'busy' | 'strained' | 'critical' | 'unknown'

export interface ColabSession {
  name: string
  endpoint: string
  hardware: string
  shape: string
  variant: string
  status: string | null
  isOrphan: boolean
}

export interface ColabSample {
  at: number
  balance: number
  usageRate: number
  activeAssignments: number
}

export interface ColabEligibility {
  eligibleGpus: string[]
  ineligibleGpus: string[]
  eligibleTpus: string[]
}

export interface WaitlistState {
  active: boolean
  tiers: string[]
  sessionName: string
  attempt: number
  maxAttempts: number
  intervalSec: number
  nextRetryAt: number | null
  lastAttemptAt: number | null
  lastMessage: string | null
  tryingTier: string | null
}

export interface PendingClaim {
  sessionName: string
  endpoint: string
  hardware: string
  acquiredAt: number
  autoReleaseAt: number
}

export interface AvailabilityRecord {
  at: number
  hour: number
  tier: string
  outcome: 'ok' | 'capacity' | 'entitlement' | 'error'
}

export interface ColabSettings {
  language: 'auto' | 'en' | 'zh-CN'
  autoRefresh: boolean
  refreshIntervalSec: number
  lowBalanceThreshold: number
  planMonthlyCu: number
  billingDay: number
  idleAlertMinutes: number
  waitlistIntervalSec: number
  waitlistAutoReleaseMin: number
  colabBinPath: string
}

export interface ColabSnapshot {
  status: 'idle' | 'ok' | 'error'
  balance: number | null
  usageRate: number | null
  activeAssignments: number
  sessions: ColabSession[]
  history: ColabSample[]
  eligibility: ColabEligibility | null
  earliestObservedAt: number | null
  lastUpdated: number | null
  error: string | null
  errorKind: 'none' | 'missing_cli' | 'auth' | 'command'
  colabPath: string | null
  refreshing: boolean
  waitlist: WaitlistState | null
  pendingClaim: PendingClaim | null
  availability: AvailabilityRecord[]
  idleSinceByEndpoint: Record<string, number>
  settings: ColabSettings
}

declare module 'orca' {
  interface PluginRequests {
    'colab.getState': { input?: { locale?: string }; output: ColabSnapshot }
    'colab.refresh': { input?: { silent?: boolean; locale?: string }; output: ColabSnapshot }
    'colab.launch': {
      input: {
        tiers: string[]
        sessionName?: string
        mode: 'once' | 'waitlist'
        intervalSec?: number
        maxAttempts?: number
      }
      output: ColabSnapshot
    }
    'colab.cancelWaitlist': { output: ColabSnapshot }
    'colab.claimSession': { input: { endpoint: string }; output: ColabSnapshot }
    'colab.clearAvailability': { output: ColabSnapshot }
    'colab.stopSession': { input: { target: string }; output: ColabSnapshot }
    'colab.stopAll': { output: ColabSnapshot }
    'colab.clearHistory': { output: ColabSnapshot }
    'colab.updateSettings': { input: Partial<ColabSettings>; output: ColabSnapshot }
  }
  interface PluginPanelEvents {
    'colab.state': ColabSnapshot
  }
}
