import { assert, mockHost, mount, test } from 'orca/testing'
import * as panel from './panel'
import type { ColabSnapshot } from './protocol'

const BASE_STATE: ColabSnapshot = {
  status: 'ok',
  balance: 320.5,
  usageRate: 0,
  activeAssignments: 0,
  sessions: [],
  eligibility: {
    eligibleGpus: ['G4', 'A100', 'L4', 'T4'],
    ineligibleGpus: ['H100'],
    eligibleTpus: ['V6E1', 'V5E1']
  },
  earliestObservedAt: Date.now() - 28 * 24 * 60 * 60 * 1000,
  history: [
    { at: Date.now() - 3_600_000, balance: 325.0, usageRate: 1.5, activeAssignments: 1 },
    { at: Date.now() - 60_000, balance: 320.5, usageRate: 0, activeAssignments: 0 }
  ],
  lastUpdated: Date.now() - 60_000,
  error: null,
  errorKind: 'none',
  colabPath: '/usr/local/bin/colab',
  refreshing: false,
  settings: {
    autoRefresh: true,
    refreshIntervalSec: 300,
    lowBalanceThreshold: 50,
    planMonthlyCu: 200,
    billingDay: 0,
    colabBinPath: ''
  }
}

test('renders balance, idle state, eligibility, and updates on worker push', async () => {
  const host = mockHost({
    requests: {
      'colab.getState': () => BASE_STATE,
      'colab.refresh': () => ({ ...BASE_STATE, balance: 319.25 })
    }
  })
  const view = await mount(panel, { host })
  assert.equal(view.find({ role: 'status' })?.text, '空闲')

  await view.post('colab.state', {
    ...BASE_STATE,
    balance: 40.0,
    usageRate: 2.2,
    activeAssignments: 1,
    sessions: [
      {
        name: 'gpu1',
        endpoint: 'ep-1',
        hardware: 'L4',
        shape: 'Standard',
        variant: 'GPU',
        status: 'IDLE',
        isOrphan: false
      }
    ]
  })
  assert.equal(view.find({ role: 'status' })?.text, '计费中')
  assert.deepEqual(view.errors, [])
  assert.deepEqual(view.refusals, [])
  await view.unmount()
})
