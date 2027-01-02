import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import {
  ConversationComposer,
  ConversationTimeline,
  type AgentMode,
  type EmbeddedConversation,
  type EmbeddedMessage,
} from '@topos/agent/client'
import type { Context } from '@topos/cordis'
import { Observable, useObservable, useT } from '@topos/core/client'
import { editModels, useModelsConfig, type ModelRef } from '@topos/models/client'
import { Button, Icon, Tooltip, useLayer, type IconSource } from '@topos/ui'
import { readConfig, updateConfig, WRITING_CONFIG } from '../config.ts'
import { reasonOf } from '../notices.ts'
import { PRESET_ICONS, presets } from './presets.ts'

/** The ones that write into the note, with one request. */
export type WriteMode = 'continue' | 'rewrite'
export type Mode = AgentMode | WriteMode

const writes = (mode: Mode): mode is WriteMode => mode === 'continue' || mode === 'rewrite'

/** What the panel can do with what is typed; the rest of the application is behind it. */
export interface PanelHost {
  ctx: Context
  /** What the question is about, as a few words of it. */
  selection?: { lines: string; text: string }
  /** Nothing is written into a note that is only read. */
  writeModes: readonly WriteMode[]
  mode: Mode
  setMode(mode: Mode): void
  /** Ask at once, without waiting for the person. */
  prompt?: string
  /** With the agent, which is there only while the chat is on. Without it the note can still be written on. */
  agent?: { ctx: Context; conversation: EmbeddedConversation }
  /** Where the question comes from. */
  context(withSelection: boolean): Pick<EmbeddedMessage, 'selection' | 'context'>
  /** A question was asked. */
  asked(): void
  /** Continue or rewrite: the panel closes and the note shows what comes. */
  write(mode: WriteMode, instruction: string): void
  insert?(text: string): void
  openInChat(): void
  openModels(): void
  close(): void
  move: {
    start(event: ReactPointerEvent): void
    resize(edge: 'right' | 'bottom' | 'corner', event: ReactPointerEvent): void
  }
}

const SILENT = new Observable({ hasMessages: false, running: false })

// as the agent names a model; a provider's id has no slash, a model's may
const idOf = ({ provider, model }: ModelRef) => `${provider}/${model}`
const refOf = (id: string): ModelRef => ({ provider: id.slice(0, id.indexOf('/')), model: id.slice(id.indexOf('/') + 1) })

/** Quick Ask: the conversation with the agent, and under it what is typed and what it is for. */
export function Panel({ host }: { host: PanelHost }) {
  const { ctx, agent } = host
  const conversation = agent?.conversation
  const t = useT(ctx)
  const { hasMessages } = useObservable(conversation?.state ?? SILENT)
  useObservable(ctx.config.values(WRITING_CONFIG))
  useModelsConfig(ctx)
  const { quickAskAssistant } = readConfig(ctx)
  const model = ctx.models.resolve('writing')
  const [failure, setFailure] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [mode, setMode] = useState(host.mode)
  const [about, setAbout] = useState(host.selection)
  const [panel, setPanel] = useState<HTMLElement | null>(null)

  const choose = (next: Mode) => {
    setMode(next)
    host.setMode(next)
  }
  const write = (how: WriteMode, text: string) => {
    if (model && (how === 'continue' || text)) host.write(how, text)
  }
  // it is quoted in the conversation from now on
  const asked = () => {
    setAbout(undefined)
    host.asked()
  }

  const first = useRef(host.prompt)
  useEffect(() => {
    const text = first.current
    first.current = undefined
    if (!text || !conversation || !model || writes(mode)) return
    const message: EmbeddedMessage = { text, mode, assistantId: quickAskAssistant, modelId: idOf(model), ...host.context(true) }
    conversation.send(message).catch((error: unknown) => setFailure(reasonOf(ctx, error)))
    asked()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, when it opens
  }, [])

  return (
    // a press between its parts keeps the focus in the window, and so a card's editor open
    <section
      ref={setPanel}
      className="topos-writing-panel"
      tabIndex={-1}
      aria-label={t('writing.quickAsk')}
      data-filled={hasMessages || undefined}
    >
      <div className="topos-writing-panel-grip" onPointerDown={host.move.start} />
      <div className="topos-writing-panel-actions">
        {hasMessages && <PanelButton name="chat" label={t('writing.openInChat')} icon="sidebarRight" run={host.openInChat} />}
        <PanelButton name="close" label={t('writing.close')} icon="close" run={host.close} />
      </div>

      {agent && hasMessages && (
        <div className="topos-writing-conversation">
          <ConversationTimeline {...agent} onInsert={host.insert} />
        </div>
      )}

      <div className="topos-writing-composer">
        {about && (
          <div className="topos-writing-about">
            <Icon icon="note" size={13} />
            <span className="topos-writing-about-text">{about.text}</span>
            <span className="topos-writing-about-lines">{about.lines}</span>
            {!writes(mode) && (
              <PanelButton name="about-remove" label={t('writing.about.remove')} icon="close" run={() => setAbout(undefined)} />
            )}
          </div>
        )}
        {agent ? (
          <ConversationComposer
            {...agent}
            mode={mode}
            onModeChange={(next) => choose(next as Mode)}
            extraModes={host.writeModes.map((id) => ({
              id,
              label: t(`writing.mode.${id}`),
              description: t(`writing.mode.${id}.description`),
              placeholder: t(`writing.placeholder.${id}`),
              allowEmpty: id === 'continue',
            }))}
            onSubmitExtra={(how, text) => write(how as WriteMode, text.trim())}
            assistantId={quickAskAssistant}
            onAssistantChange={(id) => void updateConfig(ctx, { quickAskAssistant: id })}
            modelId={model ? idOf(model) : undefined}
            onModelChange={(id) => void editModels(ctx, ({ defaults }) => ({ defaults: { ...defaults, writing: refOf(id) } }))}
            context={() => host.context(about !== undefined)}
            onSent={asked}
            onTextChange={setDraft}
            autoFocus
          />
        ) : (
          <PlainField label={t(`writing.placeholder.${mode}`)} change={setDraft} submit={(text) => writes(mode) && write(mode, text)} />
        )}
        {failure !== null && (
          <div className="topos-writing-failure" role="alert">
            {t('writing.notSent', { reason: failure })}
          </div>
        )}
        {!model && (
          <div className="topos-writing-no-model" role="status">
            <span>{t('writing.noModel')}</span>
            <Button size="sm" onClick={host.openModels}>
              {t('writing.noModel.action')}
            </Button>
          </div>
        )}
      </div>

      {panel && mode === 'continue' && !draft.trim() && model && (
        <Presets ctx={ctx} label={t('writing.presets')} panel={panel} choose={(instruction) => host.write('continue', instruction)} />
      )}

      {(['right', 'bottom', 'corner'] as const).map((edge) => (
        <div key={edge} className="topos-writing-resize" data-edge={edge} onPointerDown={(event) => host.move.resize(edge, event)} />
      ))}
    </section>
  )
}

function PanelButton({ name, label, icon, run }: { name: string; label: string; icon: IconSource; run(): void }) {
  return (
    <Tooltip label={label}>
      <button type="button" className="topos-writing-panel-button" data-do={name} aria-label={label} onClick={run}>
        <Icon icon={icon} size={14} />
      </button>
    </Tooltip>
  )
}

/** What to write, where there is no agent and so no input of the chat. */
function PlainField({ label, change, submit }: { label: string; change(text: string): void; submit(text: string): void }) {
  const field = useRef<HTMLTextAreaElement>(null)
  const [text, setText] = useState('')
  useEffect(() => field.current?.focus({ preventScroll: true }), [])
  useLayoutEffect(() => {
    field.current!.style.height = 'auto'
    field.current!.style.height = `${field.current!.scrollHeight}px`
  }, [text])
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return
    event.preventDefault()
    submit(text.trim())
  }
  return (
    <textarea
      ref={field}
      rows={1}
      value={text}
      placeholder={label}
      aria-label={label}
      onChange={(event) => {
        setText(event.target.value)
        change(event.target.value)
      }}
      onKeyDown={onKeyDown}
    />
  )
}

/** The ready instructions, under the window, or over it where there is no room. */
function Presets({ ctx, label, panel, choose }: { ctx: Context; label: string; panel: HTMLElement; choose(instruction: string): void }) {
  const ref = useRef<HTMLDivElement>(null)
  useLayer(ref, panel, 'bottom-start', 6)
  return (
    <div ref={ref} className="topos-writing-presets" role="group" aria-label={label}>
      {presets(ctx).map((preset) => (
        <button key={preset.id} type="button" onClick={() => choose(preset.instruction)}>
          <Icon icon={PRESET_ICONS[preset.icon] ?? 'agent'} size={13} />
          <span>{preset.label}</span>
        </button>
      ))}
    </div>
  )
}
