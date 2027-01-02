import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react'
import type { Context } from '@topos/cordis'
import { useT } from '@topos/core/client'
import { mountRendered } from '@topos/markdown/client'
import { Button, Icon, Tooltip, type IconSource } from '@topos/ui'
import { reasonOf } from '../notices.ts'
import { PRESET_ICONS, presets } from './presets.ts'

export type Mode = 'ask' | 'continue' | 'rewrite'

export interface Message {
  role: 'user' | 'assistant'
  content: string
}

/** What the panel can do with an answer and a question; the rest of the application is behind it. */
export interface PanelHost {
  ctx: Context
  /** Where links in answers start from. */
  path: string
  /** What the question is about, as a few words of it. */
  selection?: { lines: string; text: string }
  /** The modes offered here, which depend on the place: nothing can be written into a note that is only read. */
  modes: readonly Mode[]
  mode: Mode
  setMode(mode: Mode): void
  /** Ask at once, without waiting for the person. */
  prompt?: string
  ask(messages: readonly Message[], withSelection: boolean, signal: AbortSignal): AsyncIterable<string>
  /** Continue or rewrite: the panel closes and the note shows what comes. */
  write(mode: 'continue' | 'rewrite', instruction: string): void
  insert?(text: string): void
  openInChat?(messages: readonly Message[]): void
  openModels(): void
  /** Say that an answer is being written, with how to stop it, or that none is. */
  busy(stop: (() => void) | null): void
  /** A first question was asked. */
  started(): void
  close(): void
  move: {
    start(event: ReactPointerEvent): void
    resize(edge: 'right' | 'bottom' | 'corner', event: ReactPointerEvent): void
  }
}

const COPY: IconSource = {
  path: 'M9 9h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-8a2 2 0 0 1-2-2zM5 15a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2',
}
const INSERT: IconSource = { path: 'M4 5h16M4 19h16M12 9v6M9 12h6' }
const STOP: IconSource = { path: 'M7 7h10v10H7z' }

/** Quick Ask: a question on the left, what it is asked as below it, the answers above. */
export function Panel({ host }: { host: PanelHost }) {
  const { ctx } = host
  const t = useT(ctx)
  const [messages, setMessages] = useState<readonly Message[]>([])
  const [answering, setAnswering] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [mode, setMode] = useState(host.mode)
  const [about, setAbout] = useState(host.selection)
  const input = useRef<HTMLTextAreaElement>(null)
  const running = useRef<AbortController | null>(null)
  const ready = ctx.models.resolve('writing') !== null

  const ask = async (question: string) => {
    if (!question || answering) return
    const asked: Message[] = [...messages, { role: 'user', content: question }]
    const request = new AbortController()
    running.current = request
    setDraft('')
    setFailure(null)
    setMessages(asked)
    setAnswering(true)
    host.started()
    host.busy(() => request.abort())
    let answer = ''
    try {
      for await (const text of host.ask(asked, about !== undefined, request.signal)) {
        if (request.signal.aborted) break
        answer += text
        setMessages([...asked, { role: 'assistant', content: answer }])
      }
    } catch (error) {
      if (!request.signal.aborted) setFailure(reasonOf(ctx, error))
    }
    host.busy(null)
    setAnswering(false)
    input.current?.focus()
  }

  const submit = () => {
    const text = draft.trim()
    if (!ready) return
    if (mode === 'ask') void ask(text)
    else if (mode === 'continue' || text) host.write(mode, text)
  }

  const first = useRef(host.prompt)
  useEffect(() => {
    input.current?.focus({ preventScroll: true })
    const prompt = first.current
    first.current = undefined

    if (prompt && ready) void ask(prompt)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when it opens
  }, [])

  const list = useRef<HTMLDivElement>(null)
  useStayAtEnd(list, messages)
  useLayoutEffect(() => {
    const field = input.current
    if (!field) return
    field.style.height = 'auto'
    field.style.height = `${field.scrollHeight}px`
  }, [draft])

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return
    event.preventDefault()
    submit()
  }

  return (
    <section className="topos-writing-panel" aria-label={t('writing.quickAsk')} data-filled={messages.length > 0 || undefined}>
      <div className="topos-writing-panel-grip" onPointerDown={host.move.start} />
      <Tooltip label={t('writing.close')}>
        <button type="button" className="topos-writing-panel-button" data-do="close" aria-label={t('writing.close')} onClick={host.close}>
          <Icon icon="close" size={14} />
        </button>
      </Tooltip>

      {messages.length > 0 && (
        <div ref={list} className="topos-writing-messages" tabIndex={-1}>
          {messages.map((message, index) =>
            message.role === 'user' ? (
              <div key={index} className="topos-writing-question">
                {message.content}
              </div>
            ) : (
              <div key={index} className="topos-writing-answer">
                <Rendered ctx={ctx} path={host.path} text={message.content} />
                {!(answering && index === messages.length - 1) && <AnswerActions host={host} text={message.content} />}
              </div>
            ),
          )}
          {answering && messages.at(-1)?.role === 'user' && <div className="topos-writing-thinking">{t('writing.thinking')}</div>}
          {failure !== null && (
            <div className="topos-writing-failure" role="alert">
              {t('writing.failed', { reason: failure })}
            </div>
          )}
        </div>
      )}

      <div className="topos-writing-composer">
        {about && (
          <div className="topos-writing-about">
            <Icon icon="note" size={13} />
            <span className="topos-writing-about-text">{about.text}</span>
            <span className="topos-writing-about-lines">{about.lines}</span>
            {mode === 'ask' && (
              <Tooltip label={t('writing.about.remove')}>
                <button
                  type="button"
                  className="topos-writing-panel-button"
                  aria-label={t('writing.about.remove')}
                  onClick={() => setAbout(undefined)}
                >
                  <Icon icon="close" size={12} />
                </button>
              </Tooltip>
            )}
          </div>
        )}
        <textarea
          ref={input}
          rows={1}
          value={draft}
          placeholder={t(`writing.placeholder.${mode}`)}
          aria-label={t(`writing.placeholder.${mode}`)}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={onKeyDown}
        />
        {!ready && (
          <div className="topos-writing-no-model" role="status">
            <span>{t('writing.noModel')}</span>
            <Button size="sm" onClick={host.openModels}>
              {t('writing.noModel.action')}
            </Button>
          </div>
        )}
        <div className="topos-writing-toolbar">
          <ModeSelect
            modes={host.modes}
            mode={mode}
            onChange={(next) => {
              setMode(next)
              host.setMode(next)
              input.current?.focus()
            }}
            label={t('writing.mode')}
            name={(each) => t(`writing.mode.${each}`)}
          />
          <span className="topos-writing-toolbar-space" />
          {host.openInChat && messages.length > 0 && !answering && (
            <Tooltip label={t('writing.openInChat')}>
              <button
                type="button"
                className="topos-writing-panel-button"
                data-do="chat"
                aria-label={t('writing.openInChat')}
                onClick={() => host.openInChat!(messages)}
              >
                <Icon icon="sidebarRight" size={15} />
              </button>
            </Tooltip>
          )}
          <SendButton
            answering={answering}
            disabled={!ready || (mode !== 'continue' && !draft.trim())}
            label={t(answering ? 'writing.stop' : 'writing.send')}
            send={submit}
            stop={() => running.current?.abort()}
          />
        </div>
      </div>

      {mode === 'continue' && !draft && ready && (
        <Presets ctx={ctx} label={t('writing.presets')} choose={(instruction) => host.write('continue', instruction)} />
      )}

      {(['right', 'bottom', 'corner'] as const).map((edge) => (
        <div key={edge} className="topos-writing-resize" data-edge={edge} onPointerDown={(event) => host.move.resize(edge, event)} />
      ))}
    </section>
  )
}

/** The ready instructions, under the window, or over it where there is no room. */
function Presets({ ctx, label, choose }: { ctx: Context; label: string; choose(instruction: string): void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [above, setAbove] = useState(false)
  useLayoutEffect(() => {
    if (ref.current!.getBoundingClientRect().bottom > innerHeight - 8) setAbove(true)
  }, [])
  return (
    <div ref={ref} className="topos-writing-presets" role="group" aria-label={label} data-above={above || undefined}>
      {presets(ctx).map((preset) => (
        <button key={preset.id} type="button" onClick={() => choose(preset.instruction)}>
          <Icon icon={PRESET_ICONS[preset.icon] ?? 'agent'} size={13} />
          <span>{preset.label}</span>
        </button>
      ))}
    </div>
  )
}

function SendButton({
  answering,
  disabled,
  label,
  send,
  stop,
}: {
  answering: boolean
  disabled: boolean
  label: string
  send(): void
  stop(): void
}) {
  return (
    <Tooltip label={label}>
      <button
        type="button"
        className="topos-writing-send"
        data-do={answering ? 'stop' : 'send'}
        aria-label={label}
        disabled={!answering && disabled}
        onClick={answering ? stop : send}
      >
        <Icon icon={answering ? STOP : 'send'} size={14} />
      </button>
    </Tooltip>
  )
}

function ModeSelect({
  modes,
  mode,
  onChange,
  label,
  name,
}: {
  modes: readonly Mode[]
  mode: Mode
  onChange(mode: Mode): void
  label: string
  name(mode: Mode): string
}) {
  return (
    <label className="topos-writing-mode">
      <select aria-label={label} value={mode} disabled={modes.length < 2} onChange={(event) => onChange(event.target.value as Mode)}>
        {modes.map((each) => (
          <option key={each} value={each}>
            {name(each)}
          </option>
        ))}
      </select>
      {modes.length > 1 && <Icon icon="chevronDown" size={12} />}
    </label>
  )
}

function AnswerActions({ host, text }: { host: PanelHost; text: string }) {
  const t = useT(host.ctx)
  const [copied, setCopied] = useState(false)
  const copy = () => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    })
  }
  return (
    <div className="topos-writing-answer-actions">
      <Tooltip label={t('writing.copy')}>
        <button type="button" className="topos-writing-panel-button" data-do="copy" aria-label={t('writing.copy')} onClick={copy}>
          <Icon icon={copied ? 'check' : COPY} size={14} />
        </button>
      </Tooltip>
      {host.insert && (
        <Tooltip label={t('writing.insert')}>
          <button
            type="button"
            className="topos-writing-panel-button"
            data-do="insert"
            aria-label={t('writing.insert')}
            onClick={() => host.insert!(text)}
          >
            <Icon icon={INSERT} size={14} />
          </button>
        </Tooltip>
      )}
    </div>
  )
}

function Rendered({ ctx, path, text }: { ctx: Context; path: string; text: string }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => mountRendered(ctx, ref.current!, text, { sourcePath: path, embedChain: [] }, { breaks: true }), [ctx, path, text])
  return <div ref={ref} className="topos-writing-rendered" />
}

/** Keep the end in sight as it grows, unless the person scrolled up to read. */
function useStayAtEnd(ref: RefObject<HTMLElement | null>, content: unknown) {
  const held = useRef(true)
  useEffect(() => {
    const list = ref.current
    if (!list) return
    const onScroll = () => {
      held.current = list.scrollHeight - list.scrollTop - list.clientHeight < 24
    }
    list.addEventListener('scroll', onScroll, { passive: true })
    return () => list.removeEventListener('scroll', onScroll)
  }, [ref, content])
  useLayoutEffect(() => {
    const list = ref.current
    if (list && held.current) list.scrollTop = list.scrollHeight
  }, [ref, content])
}
