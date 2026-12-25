import { assert, test } from 'orca/testing'
import { buildExpiryRatio, buildSparklineSvg, buildTrendChartSvg } from '../panel/charts.mjs'
import { formatRelativeTime, resolveLang, t } from '../panel/i18n.mjs'
import { chooseOwnKey, pluginKeyFromPath } from './open-panel'
import {
  buildColabNotebookUrl,
  clampWaitlistPolicy,
  classifyAllocError,
  filterEligibleTiers,
  summarizeAvailabilityByHour,
  updateIdleTracker
} from './allocator'
import {
  computeHealthLevel,
  estimateExpiration,
  formatHours,
  mergeSessions,
  parseColabLogMetadata,
  parseSessionLines,
  parseUsageOutput,
  shouldRecordSample
} from './parser'

test('parses colab usage stdout', () => {
  const sample = `Current balance: 320.50 compute units\nUsage rate: 2.15/hr\nActive assignments: 1\n`
  assert.deepEqual(parseUsageOutput(sample), {
    balance: 320.5,
    usageRate: 2.15,
    activeAssignments: 1
  })
  assert.equal(parseUsageOutput('not valid'), null)
})

test('parses and merges server sessions with local status', () => {
  const server = parseSessionLines(
    '[?] ep-123 | Hardware: L4 | Shape: Standard | Variant: GPU\n[gpu2] ep-456 | Hardware: T4 | Shape: High-RAM | Variant: GPU\n'
  )
  const local = parseSessionLines(
    '[gpu1] ep-123 | Hardware: L4 | Shape: Standard | Variant: GPU | Status: BUSY (run.py)\n'
  )
  const merged = mergeSessions(server, local)
  assert.equal(merged.length, 2)
  assert.equal(merged[0].name, 'gpu1')
  assert.equal(merged[0].isOrphan, false)
  assert.equal(merged[0].status, 'BUSY (run.py)')
  assert.equal(merged[1].name, 'gpu2')
  assert.equal(merged[1].status, 'ACTIVE')
})

test('parses eligibility and earliest balance timestamp from colab.log', () => {
  const log = [
    '2026-11-26 17:10:52,134 - colab_cli.client - DEBUG - Response Body: )]}\'',
    '{"currentBalance":200,"consumptionRateHourly":0,"assignmentsCount":0,"eligibleGpus":["G4","A100","L4","T4"],"ineligibleGpus":["H100"],"eligibleTpus":["V6E1","V5E1"]}',
    '2026-12-24 18:55:29,209 - urllib3.connectionpool - DEBUG - ok',
    '{"currentBalance":320.5,"consumptionRateHourly":0,"assignmentsCount":0,"eligibleGpus":["G4","A100","L4","T4"],"ineligibleGpus":["H100"],"eligibleTpus":["V6E1","V5E1"]}'
  ].join('\n')
  const meta = parseColabLogMetadata(log)
  assert.deepEqual(meta.eligibility, {
    eligibleGpus: ['G4', 'A100', 'L4', 'T4'],
    ineligibleGpus: ['H100'],
    eligibleTpus: ['V6E1', 'V5E1']
  })
  assert.ok(meta.earliestObservedAt !== null)
  assert.equal(new Date(meta.earliestObservedAt!).getMonth(), 10)
})

test('estimates 90-day FIFO expiration batches accurately', () => {
  const now = new Date(2026, 11, 24, 12, 0, 0).getTime()
  const est = estimateExpiration({
    balance: 340,
    monthlyCu: 200,
    billingDay: 20,
    earliestObservedAt: null,
    nowMs: now
  })
  assert.ok(est !== null)
  assert.equal(est!.source, 'billing_day')
  assert.equal(est!.batches.length, 2)
  assert.equal(est!.soonestCu, 140)
  assert.equal(est!.batches[1].remainingCu, 200)
  assert.ok(est!.soonestDaysLeft > 0 && est!.soonestDaysLeft <= 90)
})

test('does not invent earlier batches before earliestObservedAt when billingDay is auto', () => {
  const now = new Date(2026, 11, 24, 12, 0, 0).getTime()
  const observed = new Date(2026, 10, 26, 17, 10, 0).getTime()
  const est = estimateExpiration({
    balance: 340.73,
    monthlyCu: 200,
    billingDay: 0,
    earliestObservedAt: observed,
    nowMs: now
  })
  assert.ok(est !== null)
  assert.equal(est!.source, 'observed')
  assert.equal(est!.batches.length, 1)
  assert.ok(est!.soonestDaysLeft >= 60 && est!.soonestDaysLeft <= 64)
})

test('computes semantic health levels and sample deduplication', () => {
  const baseSettings = {
    language: 'auto' as const,
    autoRefresh: true,
    refreshIntervalSec: 300,
    lowBalanceThreshold: 50,
    planMonthlyCu: 200,
    billingDay: 20,
    colabBinPath: ''
  }
  const now = new Date(2026, 11, 24, 12, 0, 0).getTime()
  assert.equal(
    computeHealthLevel(
      {
        status: 'ok',
        balance: 30,
        usageRate: 0,
        activeAssignments: 0,
        earliestObservedAt: null,
        settings: baseSettings
      },
      now
    ),
    'critical'
  )
  assert.equal(
    computeHealthLevel(
      {
        status: 'ok',
        balance: 180,
        usageRate: 6.8,
        activeAssignments: 1,
        earliestObservedAt: null,
        settings: baseSettings
      },
      now
    ),
    'strained'
  )
  assert.equal(
    computeHealthLevel(
      {
        status: 'ok',
        balance: 180,
        usageRate: 1.5,
        activeAssignments: 1,
        earliestObservedAt: null,
        settings: baseSettings
      },
      now
    ),
    'busy'
  )
  assert.equal(
    computeHealthLevel(
      {
        status: 'ok',
        balance: 180,
        usageRate: 0,
        activeAssignments: 0,
        earliestObservedAt: null,
        settings: baseSettings
      },
      now
    ),
    'ok'
  )

  assert.deepEqual(parseSessionLines('[colab] No active sessions found on server.\n'), [])
  const h = [{ at: 1_000, balance: 320.5, usageRate: 0, activeAssignments: 0 }]
  assert.equal(
    shouldRecordSample(h, { at: 60_000, balance: 320.5, usageRate: 0, activeAssignments: 0 }),
    false
  )
  assert.equal(
    shouldRecordSample(h, { at: 60_000, balance: 319.5, usageRate: 0, activeAssignments: 0 }),
    true
  )
  assert.equal(
    shouldRecordSample(h, { at: 700_000, balance: 320.5, usageRate: 0, activeAssignments: 0 }),
    true
  )
  assert.equal(formatHours(0.5), '30m')
  assert.equal(formatHours(12.34), '12.3h')
  assert.equal(formatHours(250.9), '251h')
})

test('resolves own plugin key from path and listing', () => {
  assert.equal(
    pluginKeyFromPath(
      '/Users/demo/Library/Application Support/Orca/plugins/Denszh.colab-monitor/abc123def4567890/src/open-panel.ts',
      'colab-monitor'
    ),
    'Denszh.colab-monitor'
  )
  assert.equal(pluginKeyFromPath('/tmp/colab-monitor/src/open-panel.ts', 'colab-monitor'), null)
  assert.equal(
    chooseOwnKey(
      [
        { key: 'Denszh.colab-monitor', status: 'running', isDev: false, panels: true },
        { key: 'local.colab-monitor', status: 'idle', isDev: true, panels: true }
      ],
      'Denszh.colab-monitor',
      'colab-monitor'
    ),
    'Denszh.colab-monitor'
  )
})

test('builds SVG sparkline, trend chart, expiry ratio, and bilingual i18n', () => {
  const samples = [
    { at: 1_000, balance: 350, usageRate: 0, activeAssignments: 0 },
    { at: 2_000, balance: 335, usageRate: 6.8, activeAssignments: 1 },
    { at: 3_000, balance: 320.5, usageRate: 6.8, activeAssignments: 1 }
  ]
  const spark = buildSparklineSvg(samples, { threshold: 50 })
  assert.ok(spark.svg.includes('<linearGradient'))
  assert.equal(spark.points.length, 3)

  const trend = buildTrendChartSvg(samples)
  assert.ok(trend.svg.includes('<svg') && trend.svg.includes('350'))
  assert.equal(trend.peakBalance, 350)

  assert.deepEqual(buildExpiryRatio(45), { pct: 50, tone: 'ok' })
  assert.deepEqual(buildExpiryRatio(5), { pct: 6, tone: 'critical' })

  assert.equal(resolveLang('auto', 'zh-CN'), 'zh-CN')
  assert.equal(resolveLang('en', 'zh-CN'), 'en')
  assert.equal(t('zh-CN', 'status.busy'), '计费中')
  assert.equal(formatRelativeTime('en', 10_000, 15_000), 'just now')
})

test('clamps waitlist policy, filters ineligible GPUs, and classifies alloc errors', () => {
  assert.deepEqual(clampWaitlistPolicy(10, 99), { intervalSec: 120, maxAttempts: 20 })
  assert.deepEqual(clampWaitlistPolicy(180, 12), { intervalSec: 180, maxAttempts: 12 })

  const eligible = filterEligibleTiers(['H100', 'G4', 'A100-80', 'G4'], ['H100'])
  assert.deepEqual(
    eligible.map((t) => t.id),
    ['G4', 'A100-80']
  )

  assert.equal(classifyAllocError('Backend rejected accelerator G4 (HTTP 400)'), 'entitlement')
  assert.equal(classifyAllocError('Backend returned HTTP 503 capacity unavailable'), 'capacity')
  assert.equal(classifyAllocError('Allocation request timed out'), 'timeout')
  assert.equal(classifyAllocError('HTTP 401 unauthorized oauth token'), 'auth')

  const url = buildColabNotebookUrl('m-s-demo-123')
  assert.ok(url.includes('dbu=%2Ftun%2Fm%2Fm-s-demo-123'))
  assert.ok(url.includes('#datalabBackendUrl=https://colab.research.google.com/tun/m/m-s-demo-123'))

  const hm = summarizeAvailabilityByHour([
    { at: 1, hour: 2, tier: 'G4', outcome: 'ok' },
    { at: 2, hour: 2, tier: 'G4', outcome: 'capacity' },
    { at: 3, hour: 14, tier: 'G4', outcome: 'capacity' }
  ])
  assert.equal(hm[2].rate, 0.5)
  assert.equal(hm[14].rate, 0)
  assert.equal(hm[5].rate, null)

  const idleMap = updateIdleTracker(
    { 'ep-1': 1000 },
    [
      { name: 's1', endpoint: 'ep-1', hardware: 'A100', shape: 'High-RAM', variant: 'GPU', status: 'IDLE', isOrphan: false },
      { name: 's2', endpoint: 'ep-2', hardware: 'L4', shape: 'Standard', variant: 'GPU', status: 'BUSY (run.py)', isOrphan: false }
    ],
    5000
  )
  assert.deepEqual(idleMap, { 'ep-1': 1000 })
})
