import { CLI_RUNTIME_IDS, type CliRuntimeId, type ProfiledRuntimeId, hasProfiles } from '../../../core/cli-runtime/index.ts'

/**
 * 用户面对的「Agent」：一个能对话的对象。每个 CLI 算一个；自带 Agent 的每个助手、
 * Hermes 的每个 profile 各算一个。
 *
 * 默认助手和默认 profile 用 `profileId: undefined` 表示，与
 * `CliSessionRef.profileId` 的约定一致。
 */
export type AgentRef =
  { kind: 'cli'; runtimeId: Exclude<CliRuntimeId, ProfiledRuntimeId> } | { kind: ProfiledRuntimeId; profileId: string | undefined }

/** 侧边栏最多钉住这么多个 Agent，再多一行放不下，也就失去了「常用」的意义。 */
export const MAX_PINNED_AGENTS = 5

/**
 * 持久化（钉住列表）用的字符串形式。前缀区分来源，id 原样拼在后面：
 * `cli:<runtimeId>`、`topos:<assistantId>`、`hermes:<profileId>`；默认的那个 id 为空。
 */
export const serializeAgentRef = (ref: AgentRef): string =>
  ref.kind === 'cli' ? `cli:${ref.runtimeId}` : `${ref.kind}:${ref.profileId ?? ''}`

const isRuntimeId = (value: string): value is CliRuntimeId => (CLI_RUNTIME_IDS as readonly string[]).includes(value)

/** 认不出的条目（例如来自更新版本的运行时）返回 null，调用方直接跳过。 */
export const parseAgentRef = (value: string): AgentRef | null => {
  const separator = value.indexOf(':')
  if (separator === -1) return null
  const kind = value.slice(0, separator)
  const id = value.slice(separator + 1)
  if (kind === 'cli') {
    return isRuntimeId(id) && !hasProfiles(id) ? { kind, runtimeId: id } : null
  }
  return isRuntimeId(kind) && hasProfiles(kind) ? { kind, profileId: id || undefined } : null
}

export const isSameAgentRef = (a: AgentRef, b: AgentRef): boolean => serializeAgentRef(a) === serializeAgentRef(b)

/** 这个 Agent 跑在哪个运行时上。 */
export const getAgentRuntimeId = (ref: AgentRef): CliRuntimeId => (ref.kind === 'cli' ? ref.runtimeId : ref.kind)

/** 某个运行时上的 Agent；没有 profile 的运行时不看 `profileId`。 */
export const agentOf = (runtimeId: CliRuntimeId, profileId?: string): AgentRef =>
  hasProfiles(runtimeId) ? { kind: runtimeId, profileId } : { kind: 'cli', runtimeId }

/** 钉住 / 取消钉住；已满时钉新的不生效，返回原列表。 */
export const togglePinnedAgent = (pinned: readonly string[], ref: AgentRef): readonly string[] => {
  const key = serializeAgentRef(ref)
  if (pinned.includes(key)) return pinned.filter((item) => item !== key)
  if (pinned.length >= MAX_PINNED_AGENTS) return pinned
  return [...pinned, key]
}
