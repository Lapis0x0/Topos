import { describe, it, expect } from 'vitest'
import {
  type AgentRef,
  MAX_PINNED_AGENTS,
  agentOf,
  getAgentRuntimeId,
  parseAgentRef,
  serializeAgentRef,
  togglePinnedAgent,
} from './agentRef.ts'

describe('agentRef', () => {
  const refs: AgentRef[] = [
    { kind: 'cli', runtimeId: 'claude-code' },
    { kind: 'cli', runtimeId: 'omp' },
    { kind: 'topos', profileId: undefined },
    { kind: 'topos', profileId: 'writer' },
    { kind: 'hermes', profileId: undefined },
    { kind: 'hermes', profileId: 'research' },
  ]

  it('round-trips every kind through its persisted string', () => {
    for (const ref of refs) {
      expect(parseAgentRef(serializeAgentRef(ref))).toEqual(ref)
    }
  })

  it('skips entries it does not recognise instead of guessing', () => {
    expect(parseAgentRef('cli:some-future-runtime')).toBeNull()
    expect(parseAgentRef('cli:hermes')).toBeNull()
    expect(parseAgentRef('cli:topos')).toBeNull()
    expect(parseAgentRef('assistant:writer')).toBeNull()
    expect(parseAgentRef('module:x')).toBeNull()
    expect(parseAgentRef('no-prefix')).toBeNull()
  })

  it('maps agents to the runtime they run on', () => {
    expect(refs.map(getAgentRuntimeId)).toEqual(['claude-code', 'omp', 'topos', 'topos', 'hermes', 'hermes'])
  })

  it('derives the current agent from the conversation runtime state', () => {
    expect(agentOf('hermes', 'research')).toEqual({
      kind: 'hermes',
      profileId: 'research',
    })
    expect(agentOf('codex', 'research')).toEqual({
      kind: 'cli',
      runtimeId: 'codex',
    })
  })

  it('pins up to the limit, and unpins regardless of the limit', () => {
    let pinned: readonly string[] = []
    for (let index = 0; index < MAX_PINNED_AGENTS + 1; index += 1) {
      pinned = togglePinnedAgent(pinned, {
        kind: 'hermes',
        profileId: `a${index}`,
      })
    }
    expect(pinned).toHaveLength(MAX_PINNED_AGENTS)
    expect(pinned).not.toContain(`hermes:a${MAX_PINNED_AGENTS}`)
    expect(togglePinnedAgent(pinned, { kind: 'hermes', profileId: 'a0' })).not.toContain('hermes:a0')
  })
})
