import { describe, it, expect, beforeEach, vi } from 'vitest'

import { type App, fileAt, folderAt } from '../../platform/app.ts'
import { renderCurrentFilePointerInjection } from '../../utils/chat/contextual-injections/currentFilePointerContext.ts'

import { buildCliEnvironmentContext, isFirstCliTurn, renderCliProjectContext } from './environment-context.ts'

vi.mock('../../utils/chat/contextual-injections/currentFilePointerContext.ts', () => ({
  renderCurrentFilePointerInjection: vi.fn(),
}))

const mockedRenderCurrentFilePointerInjection = vi.mocked(renderCurrentFilePointerInjection)

describe('buildCliEnvironmentContext', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('captures the current file position', async () => {
    const filePart = {
      type: 'text' as const,
      text: '# Current Context\nFile: Notes/plan.md\nCursor: line 42',
    }
    mockedRenderCurrentFilePointerInjection.mockReturnValue([filePart])
    const currentFile = fileAt('Notes/plan.md')

    await expect(
      buildCliEnvironmentContext({
        app: {} as App,
        runtimeId: 'hermes',
        currentFile,
        firstTurn: false,
        currentFileViewState: {
          kind: 'markdown-edit',
          visibleStartLine: 30,
          visibleEndLine: 60,
          cursorLine: 42,
          totalLines: 100,
        },
      }),
    ).resolves.toEqual([filePart])

    expect(mockedRenderCurrentFilePointerInjection).toHaveBeenCalledWith(
      expect.objectContaining({
        file: currentFile,
        viewState: expect.objectContaining({ cursorLine: 42 }),
      }),
    )
  })

  it('drops the auto-attached image for a runtime that takes no image input', async () => {
    mockedRenderCurrentFilePointerInjection.mockReturnValue([
      { type: 'image', path: 'Notes/diagram.png' },
      { type: 'text', text: '# Current Context\nFile: Notes/diagram.png' },
    ])
    const currentFile = fileAt('Notes/diagram.png')
    const app = {
      vault: {
        getFileByPath: fileAt,
        readBinary: async () => new Uint8Array([65, 66, 67]),
      },
    } as unknown as App
    const input = { app, currentFile, firstTurn: false }

    await expect(buildCliEnvironmentContext({ ...input, runtimeId: 'codex' })).resolves.toContainEqual({
      type: 'image_url',
      image_url: { url: 'data:image/png;base64,QUJD' },
    })
    await expect(buildCliEnvironmentContext({ ...input, runtimeId: 'grok' })).resolves.toEqual([
      { type: 'text', text: '# Current Context\nFile: Notes/diagram.png' },
    ])
  })

  describe('conversation-level context', () => {
    const project = {
      id: 'p1',
      name: 'Thesis',
      workspaceScope: { enabled: false, include: [], exclude: [] },
      createdAt: 0,
      updatedAt: 0,
    }
    const app = {
      vault: {
        getFileByPath: () => null,
        getFolderByPath: () => null,
      },
    } as unknown as App
    const systemPrompt = '  Answer in Chinese.  '

    beforeEach(() => {
      mockedRenderCurrentFilePointerInjection.mockReturnValue([{ type: 'text', text: '# Current Context' }])
    })

    it('opens the first turn with the global system prompt, then the project', async () => {
      const parts = await buildCliEnvironmentContext({
        app,
        runtimeId: 'codex',
        currentFile: fileAt('Notes/plan.md'),
        firstTurn: true,
        project,
        systemPrompt,
      })
      expect(parts).toHaveLength(3)
      expect(parts[0]).toEqual({
        type: 'text',
        text: '<custom_instructions>\nAnswer in Chinese.\n</custom_instructions>',
      })
      expect(parts[1]).toEqual({
        type: 'text',
        text: expect.stringContaining('Topos project "Thesis"'),
      })
      expect(parts[2]).toEqual({ type: 'text', text: '# Current Context' })
    })

    it('leaves the global system prompt out when it is blank', async () => {
      await expect(
        buildCliEnvironmentContext({
          app,
          runtimeId: 'codex',
          currentFile: fileAt('Notes/plan.md'),
          firstTurn: true,
          systemPrompt: '   ',
        }),
      ).resolves.toEqual([{ type: 'text', text: '# Current Context' }])
    })

    it('sends neither on a later turn', async () => {
      await expect(
        buildCliEnvironmentContext({
          app,
          runtimeId: 'codex',
          currentFile: fileAt('Notes/plan.md'),
          firstTurn: false,
          project,
          systemPrompt,
        }),
      ).resolves.toEqual([{ type: 'text', text: '# Current Context' }])
    })
  })
})

describe('renderCliProjectContext', () => {
  const project = {
    id: 'p1',
    name: 'Thesis',
    workspaceScope: {
      enabled: true,
      include: ['School'],
      exclude: ['School/old'],
    },
    createdAt: 0,
    updatedAt: 0,
  }
  const appWithFiles = (paths: string[]) =>
    ({
      vault: {
        getFileByPath: (path: string) => (paths.includes(path) ? fileAt(path) : null),
        getFolderByPath: (path: string) => (path === 'School' || path === '' ? folderAt(path) : null),
      },
    }) as unknown as App

  it('names the project and its focus folders as guidance', () => {
    const text = renderCliProjectContext({ app: appWithFiles([]), project })
    expect(text).toContain('Topos project "Thesis"')
    expect(text).toContain('- Focus folders: School.')
    expect(text).toContain('- Leave alone: School/old.')
    expect(text).not.toContain('Project instructions')
  })

  it('points at the instruction files of the focus folders that exist', () => {
    const text = renderCliProjectContext({ app: appWithFiles(['School/AGENTS.md']), project })
    expect(text).toContain('- Project instructions, read before acting: School/AGENTS.md')
    expect(text).not.toContain('School/CLAUDE.md')
  })
})

describe('isFirstCliTurn', () => {
  const messages = [
    { role: 'user', id: 'u1' },
    { role: 'assistant', id: 'a1' },
    { role: 'user', id: 'u2' },
  ]

  it('is the first turn only before any user message exists', () => {
    expect(isFirstCliTurn([])).toBe(true)
    expect(isFirstCliTurn(messages)).toBe(false)
  })

  it('treats rewriting the first user message as the first turn again', () => {
    expect(isFirstCliTurn(messages, 'u1')).toBe(true)
    expect(isFirstCliTurn(messages, 'u2')).toBe(false)
  })
})
