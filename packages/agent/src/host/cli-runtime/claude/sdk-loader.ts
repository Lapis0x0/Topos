import type { ClaudeSdkLoader } from './types.ts'

/** The SDK is large and only this CLI needs it, so it loads with the first conversation. */
export const loadClaudeAgentSdk: ClaudeSdkLoader = () => import('@anthropic-ai/claude-agent-sdk')
