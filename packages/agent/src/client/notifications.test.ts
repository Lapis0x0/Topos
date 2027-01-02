import { describe, expect, it } from 'vitest'
import { shouldNotify } from './notifications.ts'

describe('shouldNotify', () => {
  it('says nothing until it is turned on', () => {
    expect(shouldNotify(undefined, 'task_completed', false)).toBe(false)
  })

  it('leaves a focused window be, unless it is to tell always', () => {
    expect(shouldNotify({ enabled: true }, 'task_completed', true)).toBe(false)
    expect(shouldNotify({ enabled: true }, 'task_completed', false)).toBe(true)
    expect(shouldNotify({ enabled: true, timing: 'always' }, 'task_completed', true)).toBe(true)
  })

  it('goes by the switch of each kind of event', () => {
    const options = { enabled: true, notifyOnApprovalRequired: false }
    expect(shouldNotify(options, 'approval_required', false)).toBe(false)
    expect(shouldNotify(options, 'task_completed', false)).toBe(true)
  })
})
