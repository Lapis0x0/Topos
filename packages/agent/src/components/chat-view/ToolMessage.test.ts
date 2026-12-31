import { describe, it, expect, beforeEach, vi } from 'vitest'
vi.mock('../../contexts/language-context.tsx', () => ({
  useLanguage: () => ({
    t: (_key: string, fallback?: string) => fallback ?? '',
  }),
}))

vi.mock('./chat-runtime-actions-context.tsx', () => ({
  useChatRuntimeActions: () => ({
    actions: {},
    conversation: { runtimeId: 'codex', nativeSessionId: 'session-1' },
  }),
}))

const mockedObsidianCodeBlock = vi.fn((_: unknown) => null)
vi.mock('./ObsidianMarkdown.tsx', () => ({
  ObsidianCodeBlock: (props: unknown) => mockedObsidianCodeBlock(props),
}))

const mockedLiveTaskCard = vi.fn((_: unknown) => null)
vi.mock('./tool-cards/LiveTaskCard.tsx', () => ({
  LiveTaskCard: (props: unknown) => mockedLiveTaskCard(props),
}))

vi.mock('./tool-cards/CliSubagentCard.tsx', () => ({
  CliSubagentCard: () => null,
}))

import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { CLAUDE_EXIT_PLAN_MODE_TOOL } from '../../core/cli-runtime/claude/exitPlanMode.ts'
import { buildFileChangeRowsFromTexts } from '../../core/tools/file-change-rows.ts'
import {
  type ToolCallRequest,
  type ToolCallResponse,
  ToolCallResponseStatus,
  createCompleteToolCallArguments,
} from '../../types/tool-call.types.ts'

import { getToolHeadlineParts, getToolHeadlineText } from './toolHeadline.ts'
import ToolMessage, { getToolDisplayInfo, getToolLabels, getToolResultDisplayText } from './ToolMessage.tsx'

const labels = getToolLabels((_key, fallback) => fallback ?? '')

const renderToolCall = (request: ToolCallRequest, response: ToolCallResponse): string =>
  renderToStaticMarkup(
    React.createElement(ToolMessage, {
      message: { role: 'tool', id: 'tool-message-1', toolCalls: [{ request, response }] },
      conversationId: 'conversation-1',
    }),
  )

describe('ToolMessage rendering', () => {
  beforeEach(() => {
    mockedObsidianCodeBlock.mockClear()
    mockedLiveTaskCard.mockClear()
  })

  it('renders CLI namespaces from structured identity without parsing names', () => {
    expect(
      getToolDisplayInfo(
        {
          name: 'list_mcp_resources',
          metadata: {
            cliToolCall: {
              runtimeId: 'codex',
              eventType: 'mcpToolCall',
              namespace: 'codex',
              name: 'list_mcp_resources',
            },
          },
        },
        labels,
      ),
    ).toEqual({ displayName: 'codex:list_mcp_resources' })
  })

  it('draws a CLI file_change call from its pre-built rows instead of the arguments JSON', () => {
    const markup = renderToStaticMarkup(
      React.createElement(ToolMessage, {
        message: {
          role: 'tool',
          id: 'tool-message-1',
          toolCalls: [
            {
              request: {
                id: 'edit-approval-1',
                name: 'Approve edit: test.md',
                arguments: createCompleteToolCallArguments({
                  value: { tool: 'patch', arguments: { path: 'test.md' } },
                }),
                metadata: {
                  cliToolCall: {
                    runtimeId: 'hermes',
                    eventType: 'requestPermission',
                    name: 'Approve edit: test.md',
                    capability: 'file_change',
                  },
                  fileChangeRows: [buildFileChangeRowsFromTexts('/vault/test.md', 'kept\nold line\n', 'kept\nnew line\n')],
                },
              },
              response: { status: ToolCallResponseStatus.PendingApproval },
            },
          ],
        },
        conversationId: 'conversation-1',
      }),
    )

    expect(markup).toContain('/vault/test.md')
    expect(markup).toContain('topos-agent-edit-diff-row--removed')
    expect(markup).toContain('old line')
    expect(markup).toContain('topos-agent-edit-diff-row--added')
    expect(markup).toContain('new line')
    // The rows own the content area: no parameters / result code blocks.
    expect(mockedObsidianCodeBlock).not.toHaveBeenCalled()
  })

  it('renders approval actions for pending calls', () => {
    const markup = renderToolCall(
      { id: 'tool-1', name: 'Task', arguments: createCompleteToolCallArguments({ value: { description: 'Count vault files' } }) },
      { status: ToolCallResponseStatus.PendingApproval },
    )

    expect(markup).toContain('Allow')
    expect(markup).toContain('Reject')
    expect(markup).toContain('topos-agent-split-button')
  })

  it('hides the "allow for this chat" dropdown for a plan hand-off', () => {
    const markup = renderToolCall(
      { id: 'tool-1', name: CLAUDE_EXIT_PLAN_MODE_TOOL, arguments: createCompleteToolCallArguments({ value: {} }) },
      { status: ToolCallResponseStatus.PendingApproval },
    )

    expect(markup).toContain('Approve plan')
    expect(markup).toContain('Stay in plan')
    expect(markup).not.toContain('topos-agent-split-button')
  })

  it('does not render hidden parameters or result content while collapsed', () => {
    renderToolCall(
      {
        id: 'tool-1',
        name: 'Read',
        arguments: createCompleteToolCallArguments({ value: { padding: 'x'.repeat(100_000) } }),
      },
      { status: ToolCallResponseStatus.Success, data: { type: 'text', text: 'x'.repeat(100_000) } },
    )

    expect(mockedObsidianCodeBlock).not.toHaveBeenCalled()
  })

  it('does not mount the live command output while collapsed', () => {
    renderToolCall(
      {
        id: 'tool-1',
        name: 'Bash',
        arguments: createCompleteToolCallArguments({ value: { command: 'npm test' } }),
        metadata: { cliToolCall: { runtimeId: 'claude-code', eventType: 'tool_use', name: 'Bash', capability: 'command_execution' } },
      },
      { status: ToolCallResponseStatus.Success, data: { type: 'text', text: 'x'.repeat(100_000) } },
    )

    expect(mockedLiveTaskCard).not.toHaveBeenCalled()
  })
})

describe('getToolResultDisplayText', () => {
  it('returns text unchanged when it fits within the display budget', () => {
    const text = 'small fs_read output'
    expect(
      getToolResultDisplayText({
        status: ToolCallResponseStatus.Success,
        data: { type: 'text', text },
      }),
    ).toBe(text)
  })

  it('truncates oversized text regardless of the tool name', () => {
    const text = 'a'.repeat(20_000)
    const displayed = getToolResultDisplayText({
      status: ToolCallResponseStatus.Success,
      data: { type: 'text', text },
    })

    expect(displayed.startsWith('a'.repeat(12_000))).toBe(true)
    expect(displayed).toContain('[Display shortened by 8000 characters. The assistant received the full tool result.]')
    expect(displayed.length).toBeLessThan(text.length)
  })
})

describe('ToolMessage headline helpers', () => {
  it('appends edit deltas after the path for successful edit calls', () => {
    const displayInfo = {
      displayName: 'Text editing',
      summaryText: 'Folder/Internal Transaction Closed-loop Design Schedule.md',
    }

    expect(
      getToolHeadlineText({
        status: ToolCallResponseStatus.Success,
        displayInfo,
        labels,
        editSummary: {
          files: [],
          totalFiles: 1,
          totalAddedLines: 8,
          totalRemovedLines: 0,
          undoStatus: 'available',
        },
      }),
    ).toBe('Text editing: Folder/Internal Transaction Closed-loop Design Schedule.md +8')
  })

  it('omits zero edit deltas from headline text', () => {
    expect(
      getToolHeadlineText({
        status: ToolCallResponseStatus.Success,
        displayInfo: {
          displayName: 'Text editing',
          summaryText: 'schedule.md',
        },
        labels,
        editSummary: {
          files: [],
          totalFiles: 1,
          totalAddedLines: 0,
          totalRemovedLines: 4,
          undoStatus: 'available',
        },
      }),
    ).toBe('Text editing: schedule.md -4')
  })

  it('separates title, path, and deltas for header layout', () => {
    expect(
      getToolHeadlineParts({
        status: ToolCallResponseStatus.Success,
        displayInfo: {
          displayName: 'Text editing',
          summaryText: 'schedule.md',
        },
        labels,
        editSummary: {
          files: [],
          totalFiles: 1,
          totalAddedLines: 3,
          totalRemovedLines: 1,
          undoStatus: 'available',
        },
      }),
    ).toEqual({
      titleText: 'Text editing',
      summaryText: 'schedule.md',
      addedLines: 3,
      removedLines: 1,
    })
  })

  it('uses the shared terminal-command label for CLI command execution', () => {
    expect(
      getToolDisplayInfo(
        {
          name: 'commandExecution',
          arguments: createCompleteToolCallArguments({
            value: { command: '/bin/zsh -lc pwd', cwd: '/vault' },
          }),
          metadata: {
            cliToolCall: {
              runtimeId: 'codex',
              eventType: 'commandExecution',
              name: 'commandExecution',
              capability: 'command_execution',
            },
          },
        },
        labels,
      ),
    ).toEqual({
      displayName: 'Terminal command',
      summaryText: '/bin/zsh -lc pwd',
    })

    expect(
      getToolDisplayInfo(
        {
          name: 'Bash',
          arguments: createCompleteToolCallArguments({
            value: { command: 'ls -la' },
          }),
          metadata: {
            cliToolCall: {
              runtimeId: 'claude-code',
              eventType: 'tool_use',
              name: 'Bash',
              capability: 'command_execution',
            },
          },
        },
        labels,
      ),
    ).toEqual({
      displayName: 'Terminal command',
      summaryText: 'ls -la',
    })
  })

  it('uses basename plus arguments for long single command headlines', () => {
    expect(
      getToolDisplayInfo(
        {
          name: 'Bash',
          arguments: createCompleteToolCallArguments({
            value: { command: '/Applications/Obsidian.app/Contents/MacOS/obsidian-cli plugin:reload id=yolo' },
          }),
          metadata: { cliToolCall: { runtimeId: 'claude-code', eventType: 'tool_use', name: 'Bash', capability: 'command_execution' } },
        },
        labels,
      ),
    ).toEqual({
      displayName: 'Terminal command',
      summaryText: 'obsidian-cli plugin:reload id=yolo',
    })
  })
})
