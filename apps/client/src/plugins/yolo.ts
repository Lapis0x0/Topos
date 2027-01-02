import '@topos/models/client/styles.css'
import '@topos/agent/client/styles.css'
import '@topos/knowledge/client/styles.css'
import '@topos/writing/client/styles.css'
import { agentClient } from '@topos/agent/client'
import type { Context } from '@topos/cordis'
import { knowledgeClient } from '@topos/knowledge/client'
import { modelsClient } from '@topos/models/client'
import { writingClient } from '@topos/writing/client'

/** What switching YOLO off would cut short. */
function underway(ctx: Context) {
  ctx.plugins.onSwitchOff('yolo', () => {
    const runs = ctx.agent.connection.runs.getSnapshot().length
    const knowledge = ctx.knowledge.state.getSnapshot()
    const downloading = Object.values(knowledge?.localModels ?? {}).some(({ status }) => status === 'downloading')
    return [
      runs > 0 && ctx.i18n.t('app.plugin.yolo.running', { count: runs }),
      knowledge?.activeKbId && ctx.i18n.t('app.plugin.yolo.indexing'),
      downloading && ctx.i18n.t('app.plugin.yolo.downloading'),
    ].filter((work) => typeof work === 'string')
  })
}
underway.inject = ['agent', 'i18n', 'knowledge', 'plugins']

/** YOLO in the page: the models, the chat, the knowledge bases and writing with a model, switched as one. */
export default function yolo(ctx: Context) {
  ctx.use(modelsClient)
  ctx.use(agentClient)
  ctx.use(knowledgeClient)
  ctx.use(writingClient)
  ctx.use(underway)
}
