import {
  atom,
  Badge,
  Box,
  Button,
  Callout,
  Card,
  Code,
  EmptyState,
  Grid,
  Heading,
  IconButton,
  KeyValue,
  plugin,
  Progress,
  read,
  RelativeTime,
  Row,
  Select,
  Separator,
  set,
  shell,
  Spinner,
  Stack,
  Switch,
  Tab,
  Table,
  Tabs,
  Text,
  type PanelContext,
  type TableColumn,
  type TableRow
} from 'orca'
import {
  ACCELERATOR_SPECS,
  estimateExpiration,
  formatHours,
  formatRateRange,
  formatShortDate
} from './parser'
import type { ColabEligibility, ColabSample, ColabSettings, ColabSnapshot } from './protocol'

const INITIAL_SETTINGS: ColabSettings = {
  autoRefresh: true,
  refreshIntervalSec: 300,
  lowBalanceThreshold: 50,
  planMonthlyCu: 200,
  billingDay: 0,
  colabBinPath: ''
}

const snapshot = atom<ColabSnapshot | null>(null)
const activeTab = atom('colab-tab', 'overview', { persist: 'plugin' })
const busyAction = atom<string | null>(null)
const confirmStopAll = atom(false)

const INTERVAL_OPTIONS = [
  { value: '60', label: '1 分钟' },
  { value: '180', label: '3 分钟' },
  { value: '300', label: '5 分钟' },
  { value: '900', label: '15 分钟' },
  { value: '1800', label: '30 分钟' },
  { value: '3600', label: '1 小时' }
] as const

const THRESHOLD_OPTIONS = [
  { value: '20', label: '20 CU' },
  { value: '50', label: '50 CU' },
  { value: '100', label: '100 CU' },
  { value: '150', label: '150 CU' }
] as const

const PLAN_OPTIONS = [
  { value: '0', label: '关闭过期估算' },
  { value: '100', label: '100 CU/月 (Colab Pro)' },
  { value: '200', label: '200 CU/月 (Google AI Pro)' },
  { value: '500', label: '500 CU/月 (Colab Pro+)' },
  { value: '1000', label: '1000 CU/月' }
] as const

const BILLING_DAY_OPTIONS = [
  { value: '0', label: '自动估算（按本机 colab.log）' },
  ...Array.from({ length: 28 }, (_, i) => ({
    value: String(i + 1),
    label: `每月 ${i + 1} 号`
  }))
]

const SPEC_COLUMNS: TableColumn[] = [
  { key: 'gpu', label: '档位', minWidth: 'sm' },
  { key: 'vram', label: '显存', hideBelow: 'sm' },
  { key: 'rate', label: 'CU/hr', align: 'end', width: 'sm' },
  { key: 'hours', label: '可跑', align: 'end', width: 'sm' }
]

const EXPIRY_COLUMNS: TableColumn[] = [
  { key: 'grant', label: '预计到账', width: 'sm' },
  { key: 'expires', label: '预计过期', width: 'sm' },
  { key: 'cu', label: '剩余 CU', align: 'end', width: 'xs' },
  { key: 'days', label: '倒计时', align: 'end', width: 'xs' }
]

const HISTORY_COLUMNS: TableColumn[] = [
  { key: 'time', label: '时间', width: 'sm' },
  { key: 'balance', label: '余额', align: 'end', width: 'xs' },
  { key: 'delta', label: '变化', align: 'end', width: 'xs' },
  { key: 'rate', label: '速率', align: 'end', width: 'xs', hideBelow: 'sm' },
  { key: 'active', label: '实例', align: 'end', width: 'xs' }
]

async function refresh(): Promise<void> {
  if (read(busyAction)) return
  set(busyAction, 'refresh')
  try {
    const next = await plugin.request('colab.refresh', { silent: false })
    set(snapshot, next)
  } finally {
    set(busyAction, null)
  }
}

async function stopOne(target: string): Promise<void> {
  if (read(busyAction)) return
  set(busyAction, `stop:${target}`)
  try {
    const next = await plugin.request('colab.stopSession', { target })
    set(snapshot, next)
  } finally {
    set(busyAction, null)
  }
}

async function stopAll(): Promise<void> {
  if (read(busyAction)) return
  set(confirmStopAll, false)
  set(busyAction, 'stop-all')
  try {
    const next = await plugin.request('colab.stopAll')
    set(snapshot, next)
  } finally {
    set(busyAction, null)
  }
}

async function clearHistory(): Promise<void> {
  const next = await plugin.request('colab.clearHistory')
  set(snapshot, next)
}

async function patchSettings(patch: Partial<ColabSettings>): Promise<void> {
  const next = await plugin.request('colab.updateSettings', patch)
  set(snapshot, next)
}

function getStatusBadge(state: ColabSnapshot): {
  text: string
  tone: 'neutral' | 'success' | 'warning' | 'danger' | 'accent'
} {
  if (state.status === 'error') return { text: '异常', tone: 'danger' }
  if (state.balance === null) return { text: '待同步', tone: 'neutral' }
  if ((state.usageRate ?? 0) > 0 || state.activeAssignments > 0) {
    return { text: '计费中', tone: 'warning' }
  }
  if (state.balance < state.settings.lowBalanceThreshold) {
    return { text: '低余额', tone: 'danger' }
  }
  return { text: '空闲', tone: 'success' }
}

function computeHistoryStats(history: readonly ColabSample[]) {
  if (history.length === 0) {
    return { maxBal: null, minBal: null, totalSpent: 0, peakRate: 0 }
  }
  let maxBal = history[0].balance
  let minBal = history[0].balance
  let totalSpent = 0
  let peakRate = history[0].usageRate
  for (let i = 0; i < history.length; i++) {
    const s = history[i]
    if (s.balance > maxBal) maxBal = s.balance
    if (s.balance < minBal) minBal = s.balance
    if (s.usageRate > peakRate) peakRate = s.usageRate
    if (i > 0) {
      const diff = history[i - 1].balance - s.balance
      if (diff > 0) totalSpent += diff
    }
  }
  return { maxBal, minBal, totalSpent, peakRate }
}

function buildSpecRows(balance: number | null, eligibility: ColabEligibility | null): TableRow[] {
  const ineligibleSet = new Set(eligibility?.ineligibleGpus ?? [])
  return ACCELERATOR_SPECS.map((spec) => {
    const unavailable = ineligibleSet.has(spec.apiKey)
    return {
      key: spec.id,
      disabled: unavailable,
      cells: {
        gpu: unavailable ? `${spec.label} (未授权)` : spec.label,
        vram: spec.vram,
        rate:
          Math.abs(spec.rateMax - spec.rateMin) < 0.05
            ? `${spec.rateMin.toFixed(1)}`
            : `${spec.rateMin.toFixed(1)}–${spec.rateMax.toFixed(1)}`,
        hours: unavailable ? '—' : balance === null ? '--' : formatRateRange(balance, spec)
      }
    }
  })
}

function buildHistoryRows(history: readonly ColabSample[]): TableRow[] {
  const rows: TableRow[] = []
  for (let i = history.length - 1; i >= 0; i--) {
    const cur = history[i]
    const prev = i > 0 ? history[i - 1] : null
    const diff = prev ? cur.balance - prev.balance : 0
    const deltaText =
      !prev || Math.abs(diff) < 0.01 ? '—' : diff > 0 ? `+${diff.toFixed(2)}` : diff.toFixed(2)
    rows.push({
      key: `${cur.at}-${i}`,
      cells: {
        time: { type: 'relative', at: cur.at, format: 'short' },
        balance: cur.balance.toFixed(2),
        delta: deltaText,
        rate: cur.usageRate.toFixed(2),
        active: cur.activeAssignments
      }
    })
  }
  return rows
}

function EligibilityCard({ eligibility }: { eligibility: ColabEligibility }) {
  return (
    <Card
      title="账号可用加速器"
      description="从 Google Colab 接口实测读取的当前账号授权列表"
    >
      <Stack gap="xs">
        <Row gap="xs" wrap align="center">
          <Text size="xs" muted>
            GPU:
          </Text>
          {eligibility.eligibleGpus.map((g) => (
            <Badge key={`ok-${g}`} tone="success">
              {g}
            </Badge>
          ))}
          {eligibility.ineligibleGpus.map((g) => (
            <Badge key={`no-${g}`} tone="danger">
              {g} 不可用
            </Badge>
          ))}
        </Row>
        {eligibility.eligibleTpus.length > 0 && (
          <Row gap="xs" wrap align="center">
            <Text size="xs" muted>
              TPU:
            </Text>
            {eligibility.eligibleTpus.map((t) => (
              <Badge key={`tpu-${t}`} tone="accent">
                {t}
              </Badge>
            ))}
          </Row>
        )}
      </Stack>
    </Card>
  )
}

function OverviewTab({ state, action }: { state: ColabSnapshot; action: string | null }) {
  const confirm = read(confirmStopAll)
  const balance = state.balance
  const expiry = estimateExpiration({
    balance,
    monthlyCu: state.settings.planMonthlyCu,
    billingDay: state.settings.billingDay,
    earliestObservedAt: state.earliestObservedAt
  })

  return (
    <Stack gap="md">
      <Card
        title={`活跃实例 (${state.sessions.length || state.activeAssignments})`}
        description="实时列出当前占用 CU 的云端 GPU / TPU 会话"
      >
        {state.sessions.length === 0 && state.activeAssignments === 0 ? (
          <EmptyState
            icon="cloud"
            title="当前没有运行中的实例"
            description="消耗速率为 0.00 CU/hr，不扣额度。可随时让 Agent 调 colab_gpu_run 或终端跑 colab new。"
          />
        ) : (
          <Stack gap="sm">
            {state.sessions.map((s) => {
              const target = s.isOrphan ? s.endpoint : s.name
              const stopping = action === `stop:${target}`
              return (
                <Box
                  key={s.endpoint}
                  padding="sm"
                  border
                  radius="md"
                  background="muted"
                  direction="column"
                  gap="xs"
                >
                  <Row justify="between" align="center" gap="xs">
                    <Row gap="xs" align="center">
                      <Text weight="semibold" truncate>
                        {s.isOrphan ? '未命名云端实例' : s.name}
                      </Text>
                      <Badge tone={s.status?.startsWith('BUSY') ? 'warning' : 'success'}>
                        {s.status ?? 'ACTIVE'}
                      </Badge>
                    </Row>
                    <Button
                      size="xs"
                      tone="danger"
                      variant="outline"
                      icon="stop"
                      disabled={Boolean(action)}
                      onPress={() => void stopOne(target)}
                    >
                      {stopping ? '停止中...' : '停止'}
                    </Button>
                  </Row>
                  <Row gap="xs" wrap>
                    <Badge tone="accent">{s.hardware}</Badge>
                    <Badge tone="neutral">{s.shape}</Badge>
                    <Badge tone="neutral">{s.variant}</Badge>
                  </Row>
                  <Text muted size="xs" truncate>
                    Endpoint: <Code>{s.endpoint}</Code>
                  </Text>
                </Box>
              )
            })}

            <Separator />

            <Row justify="end" gap="xs">
              {confirm ? (
                <>
                  <Button size="xs" variant="ghost" onPress={() => set(confirmStopAll, false)}>
                    取消
                  </Button>
                  <Button
                    size="xs"
                    tone="danger"
                    variant="solid"
                    icon="warning"
                    disabled={Boolean(action)}
                    onPress={() => void stopAll()}
                  >
                    确认释放全部
                  </Button>
                </>
              ) : (
                <Button
                  size="xs"
                  tone="danger"
                  variant="outline"
                  icon="stop"
                  disabled={Boolean(action)}
                  onPress={() => set(confirmStopAll, true)}
                >
                  一键释放全部实例
                </Button>
              )}
            </Row>
          </Stack>
        )}
      </Card>

      {expiry && (
        <Card
          title="预计过期倒计时（FIFO 估算）"
          description={
            expiry.source === 'billing_day'
              ? `按每月 ${state.settings.billingDay} 号发放 ${state.settings.planMonthlyCu} CU + 90 天过期推算`
              : 'Colab API 不返回过期日；可在「设置与规则」填每月到账日提高精度'
          }
        >
          <Stack gap="sm">
            <Table
              label="Colab 算力批次到期估算表"
              columns={EXPIRY_COLUMNS}
              rows={expiry.batches.map((b, idx) => ({
                key: `batch-${idx}-${b.grantedAt}`,
                cells: {
                  grant: formatShortDate(b.grantedAt),
                  expires: formatShortDate(b.expiresAt),
                  cu: b.remainingCu.toFixed(1),
                  days: `${b.daysLeft}天`
                }
              }))}
            />
          </Stack>
        </Card>
      )}

      {state.eligibility && <EligibilityCard eligibility={state.eligibility} />}

      <Card
        title="各档位算力续航估算"
        description="按当前余额与常见消耗速率实时换算（以启动后实时费率为准）"
      >
        <Table
          label="Colab GPU 续航估算表"
          columns={SPEC_COLUMNS}
          rows={buildSpecRows(balance, state.eligibility)}
          maxHeight="md"
        />
      </Card>
    </Stack>
  )
}

function HistoryTab({ state }: { state: ColabSnapshot }) {
  const stats = computeHistoryStats(state.history)
  const balance = state.balance ?? 0
  const t4Hours = balance / 1.15
  const l4Hours = balance / 2.2
  const a100Hours = balance / 6.8
  const maxBarHours = 360

  return (
    <Stack gap="md">
      <Card title="监控期统计" description="数据持久化保存在本地插件存储（最多 120 条采样）">
        <KeyValue
          label="算力趋势摘要"
          items={[
            { label: '采样点数', value: state.history.length },
            { label: '最高余额', value: stats.maxBal === null ? '--' : `${stats.maxBal.toFixed(2)} CU` },
            { label: '最低余额', value: stats.minBal === null ? '--' : `${stats.minBal.toFixed(2)} CU` },
            {
              label: '累计消耗',
              value: `${stats.totalSpent.toFixed(2)} CU`,
              tone: stats.totalSpent > 0 ? 'warning' : 'success'
            },
            {
              label: '峰值速率',
              value: `${stats.peakRate.toFixed(2)} CU/hr`,
              tone: stats.peakRate > 0 ? 'warning' : 'neutral'
            }
          ]}
        />
      </Card>

      <Card title="主力档位续航对比" description="直观对比当前余额能跑多少小时">
        <Stack gap="sm">
          <Stack gap="xs">
            <Row justify="between">
              <Text size="xs" weight="medium">
                T4 (16GB · 轻量/批量)
              </Text>
              <Text size="xs" muted>
                ~{formatHours(t4Hours)}
              </Text>
            </Row>
            <Progress label="T4 续航" labelHidden value={Math.min(100, (t4Hours / maxBarHours) * 100)} />
          </Stack>
          <Stack gap="xs">
            <Row justify="between">
              <Text size="xs" weight="medium">
                L4 (24GB · 主力性价比)
              </Text>
              <Text size="xs" muted>
                ~{formatHours(l4Hours)}
              </Text>
            </Row>
            <Progress label="L4 续航" labelHidden value={Math.min(100, (l4Hours / maxBarHours) * 100)} />
          </Stack>
          <Stack gap="xs">
            <Row justify="between">
              <Text size="xs" weight="medium">
                A100 80GB (大模型微调)
              </Text>
              <Text size="xs" muted>
                ~{formatHours(a100Hours)}
              </Text>
            </Row>
            <Progress label="A100 续航" labelHidden value={Math.min(100, (a100Hours / maxBarHours) * 100)} />
          </Stack>
        </Stack>
      </Card>

      <Card title="余额采样日志" description="余额、速率或实例数变化时自动记一条；平稳时每 10 分钟记一条">
        <Stack gap="sm">
          <Table
            label="Colab 算力历史采样表"
            columns={HISTORY_COLUMNS}
            rows={buildHistoryRows(state.history)}
            emptyText="暂无历史记录，刷新一次即可开始记录。"
            maxHeight="md"
          />
          {state.history.length > 0 && (
            <Row justify="end">
              <Button size="xs" variant="ghost" icon="delete" onPress={() => void clearHistory()}>
                清空历史记录
              </Button>
            </Row>
          )}
        </Stack>
      </Card>
    </Stack>
  )
}

function SettingsTab({ state }: { state: ColabSnapshot }) {
  const s = state.settings
  return (
    <Stack gap="md">
      <Card title="监控偏好设置" description="修改立即生效并同步到后台轮询器">
        <Stack gap="sm">
          <Switch
            label="自动定时刷新（状态栏常驻更新）"
            checked={s.autoRefresh}
            onChange={(checked) => void patchSettings({ autoRefresh: checked })}
          />
          <Select
            label="刷新间隔"
            value={String(s.refreshIntervalSec)}
            options={INTERVAL_OPTIONS}
            disabled={!s.autoRefresh}
            onChange={(value) => void patchSettings({ refreshIntervalSec: Number(value) })}
          />
          <Select
            label="低余额预警阈值"
            value={String(Math.round(s.lowBalanceThreshold))}
            options={THRESHOLD_OPTIONS}
            onChange={(value) => void patchSettings({ lowBalanceThreshold: Number(value) })}
          />
          <Select
            label="订阅每月发放算力"
            value={String(s.planMonthlyCu)}
            options={PLAN_OPTIONS}
            onChange={(value) => void patchSettings({ planMonthlyCu: Number(value) })}
          />
          <Select
            label="每月扣款 / 到账日"
            value={String(s.billingDay)}
            options={BILLING_DAY_OPTIONS}
            disabled={s.planMonthlyCu <= 0}
            onChange={(value) => void patchSettings({ billingDay: Number(value) })}
          />
        </Stack>
      </Card>

      <Card title="常用终端命令">
        <Code block>
          {[
            'colab usage            # 查看算力余额与实时速率',
            'colab sessions         # 查看活跃云端实例',
            'colab run ./script.py  # 一次性任务（跑完自动释放）',
            'colab stop --all       # 释放全部持久实例',
            'colab whoami           # 检查或重新登录授权'
          ].join('\n')}
        </Code>
      </Card>

      <Callout tone="accent" title="90 天滚动过期与合规提醒" icon="info">
        <Stack gap="xs">
          <Text size="xs">
            • Google Colab 官方 API 不返回逐笔扣费账单或每批精确过期日，本面板的到期倒计时按「<Text weight="semibold">90 天 FIFO 先进先出</Text>」规则推算。
          </Text>
          <Text size="xs">
            • 余额会在你每次刷新变化时自动写入本地「趋势」日志，补足官方没有历史记录的短板。
          </Text>
          <Text size="xs">
            • 严禁在 Colab 搭建常驻对外 LLM 反代或保活脚本；持久会话用完务必及时释放。
          </Text>
        </Stack>
      </Callout>

      <Row justify="between" align="center">
        <Text size="xs" muted truncate>
          CLI: {state.colabPath ?? '未检测到'}
        </Text>
        <Button
          size="xs"
          variant="outline"
          icon="open-external"
          onPress={() => void shell.openExternal('https://colab.research.google.com/signup')}
        >
          打开 Colab 网页端
        </Button>
      </Row>
    </Stack>
  )
}

export function setup(ctx: PanelContext): void {
  ctx.subscriptions.push(
    plugin.on('colab.state', (next) => {
      set(snapshot, next)
    })
  )
  void plugin.request('colab.getState').then((initial) => {
    set(snapshot, initial)
    if (initial.balance === null && initial.status !== 'error') {
      void refresh()
    }
  })
}

export default function Panel() {
  const state = read(snapshot)
  const action = read(busyAction)
  const tab = read(activeTab)

  if (!state) {
    return (
      <Box padding="md" direction="column" gap="sm" align="center">
        <Spinner label="正在加载 Colab 监控面板..." />
      </Box>
    )
  }

  const settings = state.settings ?? INITIAL_SETTINGS
  const badge = getStatusBadge(state)
  const balance = state.balance
  const rate = state.usageRate ?? 0
  const low = balance !== null && balance < settings.lowBalanceThreshold
  const expiry = estimateExpiration({
    balance,
    monthlyCu: settings.planMonthlyCu,
    billingDay: settings.billingDay,
    earliestObservedAt: state.earliestObservedAt
  })
  const rollingCap = settings.planMonthlyCu > 0 ? settings.planMonthlyCu * 3 : 600
  const capPercent = balance !== null ? Math.min(100, (balance / rollingCap) * 100) : 0
  const runwayText =
    balance === null
      ? '--'
      : rate > 0
        ? `约 ${formatHours(balance / rate)}`
        : `L4 ~${formatHours(balance / 2.2)}`
  const runwaySub =
    rate > 0
      ? '按当前实时速率估算'
      : balance === null
        ? '等待数据同步'
        : `T4 ~${formatHours(balance / 1.15)}`

  return (
    <Box padding="sm" direction="column" gap="md">
      <Row justify="between" align="center" gap="xs">
        <Row gap="xs" align="center">
          <Heading level={2}>Colab 算力监控</Heading>
          <Badge tone={badge.tone}>{badge.text}</Badge>
        </Row>
        <Row gap="xs" align="center">
          <IconButton
            icon="refresh"
            label="刷新算力用量"
            tooltip="立即刷新 Colab 余额与会话"
            size="xs"
            variant="ghost"
            disabled={Boolean(action) || state.refreshing}
            onPress={() => void refresh()}
          />
          <IconButton
            icon="open-external"
            label="打开 Colab 网页端"
            tooltip="在浏览器打开 Google Colab"
            size="xs"
            variant="ghost"
            onPress={() => void shell.openExternal('https://colab.research.google.com/')}
          />
        </Row>
      </Row>

      {state.status === 'error' && (
        <Callout tone="danger" title="获取 Colab 状态失败" icon="error">
          <Stack gap="xs">
            <Text size="xs">{state.error ?? '未知错误'}</Text>
            {state.errorKind === 'auth' && (
              <Text size="xs" muted>
                请在终端执行 <Code>colab whoami</Code> 完成授权后点击刷新。
              </Text>
            )}
          </Stack>
        </Callout>
      )}

      {state.status === 'ok' && rate > 0 && (
        <Callout tone="warning" title="正在计费中" icon="zap">
          <Text size="xs">
            当前有 {state.activeAssignments} 个活跃实例，消耗速率 {rate.toFixed(2)} CU/hr。任务结束后请及时释放以免浪费额度。
          </Text>
        </Callout>
      )}

      {state.status === 'ok' && low && (
        <Callout tone="danger" title="余额低于预警阈值" icon="warning">
          <Text size="xs">
            当前余额 {balance.toFixed(2)} CU（阈值 {settings.lowBalanceThreshold} CU），请优先安排轻量档位或等待下月配额到账。
          </Text>
        </Callout>
      )}

      {state.status === 'ok' && expiry && expiry.soonestDaysLeft <= 14 && (
        <Callout tone="warning" title="有算力批次即将过期（估算）" icon="calendar">
          <Text size="xs">
            约 {expiry.soonestCu.toFixed(1)} CU 预计在 {formatShortDate(expiry.soonestExpiresAt)}（{expiry.soonestDaysLeft} 天后）到期，建议优先消化。
          </Text>
        </Callout>
      )}

      <Grid columns={2} gap="sm">
        <Box
          padding="sm"
          border={low ? 'danger' : true}
          radius="md"
          background="card"
          direction="column"
          gap="xs"
        >
          <Text size="xs" muted>
            当前余额
          </Text>
          <Text size="md" weight="semibold" tone={low ? 'danger' : 'accent'}>
            {balance === null ? '--' : `${balance.toFixed(2)} CU`}
          </Text>
          <Progress label={`相对 ${rollingCap} CU 上限`} labelHidden value={capPercent} />
          <Text size="xs" muted>
            {expiry
              ? `${expiry.source === 'billing_day' ? '' : '约 '}${expiry.soonestDaysLeft} 天后首批到期`
              : `距 ${rollingCap} CU 上限 ${Math.round(capPercent)}%`}
          </Text>
        </Box>

        <Box
          padding="sm"
          border={rate > 0 ? 'warning' : true}
          radius="md"
          background="card"
          direction="column"
          gap="xs"
        >
          <Text size="xs" muted>
            实时速率
          </Text>
          <Text size="md" weight="semibold" tone={rate > 0 ? 'warning' : 'success'}>
            {balance === null ? '--' : `${rate.toFixed(2)} /hr`}
          </Text>
          <Text size="xs" muted>
            {rate > 0 ? '正在扣除算力单元' : '空闲零消耗'}
          </Text>
        </Box>

        <Box padding="sm" border radius="md" background="card" direction="column" gap="xs">
          <Text size="xs" muted>
            预计续航
          </Text>
          <Text size="md" weight="semibold">
            {runwayText}
          </Text>
          <Text size="xs" muted>
            {runwaySub}
          </Text>
        </Box>

        <Box padding="sm" border radius="md" background="card" direction="column" gap="xs">
          <Text size="xs" muted>
            活跃实例
          </Text>
          <Text size="md" weight="semibold" tone={state.activeAssignments > 0 ? 'warning' : 'neutral'}>
            {state.activeAssignments}
          </Text>
          <Text size="xs" muted>
            {state.refreshing || action === 'refresh' ? (
              '同步中...'
            ) : state.lastUpdated ? (
              <RelativeTime at={state.lastUpdated} format="short" />
            ) : (
              '尚未同步'
            )}
          </Text>
        </Box>
      </Grid>

      <Tabs label="监控视图" value={tab} onChange={(value) => set(activeTab, value)}>
        <Tab value="overview" label="概览" icon="gauge">
          <OverviewTab state={{ ...state, settings }} action={action} />
        </Tab>
        <Tab value="history" label="趋势" icon="activity">
          <HistoryTab state={state} />
        </Tab>
        <Tab value="settings" label="设置与规则" icon="settings">
          <SettingsTab state={{ ...state, settings }} />
        </Tab>
      </Tabs>
    </Box>
  )
}
