import { defineCheck } from 'orca/testing'

const NOW = Date.now()
const DAY_MS = 24 * 60 * 60 * 1000

export default defineCheck({
  idle: {
    storage: {
      'colab-monitor:state': {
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
        earliestObservedAt: NOW - 28 * DAY_MS,
        lastUpdated: NOW - 45_000,
        error: null,
        errorKind: 'none',
        colabPath: '/usr/local/bin/colab',
        settings: {
          autoRefresh: true,
          refreshIntervalSec: 300,
          lowBalanceThreshold: 50,
          planMonthlyCu: 200,
          billingDay: 0,
          colabBinPath: ''
        }
      },
      'colab-monitor:history': [
        { at: NOW - 7_200_000, balance: 324.9, usageRate: 2.2, activeAssignments: 1 },
        { at: NOW - 3_600_000, balance: 320.5, usageRate: 0, activeAssignments: 0 }
      ]
    }
  },
  burning: {
    storage: {
      'colab-monitor:state': {
        status: 'ok',
        balance: 42.5,
        usageRate: 6.8,
        activeAssignments: 1,
        sessions: [
          {
            name: 'gpu1',
            endpoint: 'm-s-demo-1234',
            hardware: 'A100',
            shape: 'High-RAM',
            variant: 'GPU',
            status: 'BUSY (train.py)',
            isOrphan: false
          }
        ],
        eligibility: {
          eligibleGpus: ['G4', 'A100', 'L4', 'T4'],
          ineligibleGpus: ['H100'],
          eligibleTpus: ['V6E1', 'V5E1']
        },
        earliestObservedAt: NOW - 82 * DAY_MS,
        lastUpdated: NOW - 10_000,
        error: null,
        errorKind: 'none',
        colabPath: '/usr/local/bin/colab',
        settings: {
          autoRefresh: true,
          refreshIntervalSec: 300,
          lowBalanceThreshold: 50,
          planMonthlyCu: 200,
          billingDay: 0,
          colabBinPath: ''
        }
      },
      'colab-monitor:history': [
        { at: NOW - 1_800_000, balance: 45.9, usageRate: 6.8, activeAssignments: 1 },
        { at: NOW - 10_000, balance: 42.5, usageRate: 6.8, activeAssignments: 1 }
      ]
    }
  }
})
