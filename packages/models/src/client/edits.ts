import type { Context } from '@topos/cordis'
import {
  isModel,
  MODELS_CONFIG,
  type ChatModel,
  type EmbeddingModel,
  type ModelRef,
  type ModelsConfig,
  readModelsConfig,
} from '../shared/index.ts'

/** A change to the settings: what of them is new. */
export type Edit = (config: ModelsConfig) => Partial<ModelsConfig>

export async function editModels(ctx: Context, edit: Edit): Promise<void> {
  // at hand from the start: the change is still made when this plugin is unloaded meanwhile
  const { config } = ctx
  await config.ready(MODELS_CONFIG)
  await config.update(MODELS_CONFIG, { ...edit(readModelsConfig(config.values(MODELS_CONFIG).getSnapshot())) })
}

/** Whether the person chose this model for something. */
export const isChosen = ({ defaults }: ModelsConfig, model: ChatModel): boolean =>
  Object.values(defaults).some((ref) => isModel(ref)(model))

/** The choices with every one of `from` turned into `to`, or taken back without it. */
const choicesMoved = (defaults: ModelsConfig['defaults'], from: (ref: ModelRef) => boolean, to?: ModelRef): ModelsConfig['defaults'] =>
  Object.fromEntries(Object.entries(defaults).flatMap(([slot, ref]) => (!from(ref) ? [[slot, ref]] : to ? [[slot, to]] : [])))

/** `items` with the one at `from` put at `to`. */
export const movedItem = <T>(items: readonly T[], from: number, to: number): T[] => items.toSpliced(from, 1).toSpliced(to, 0, items[from]!)

/** Take a provider out, with its models and what they were chosen for. */
export const providerRemoved =
  (id: string): Edit =>
  ({ providers, chatModels, embeddingModels, defaults }) => ({
    providers: providers.filter((provider) => provider.id !== id),
    chatModels: chatModels.filter(({ providerId }) => providerId !== id),
    embeddingModels: embeddingModels.filter(({ providerId }) => providerId !== id),
    defaults: choicesMoved(defaults, ({ provider }) => provider === id),
  })

/** Put `next` where the model `ref` is; what that one was chosen for goes on with it. */
export const chatModelReplaced =
  (ref: ModelRef, next: ChatModel): Edit =>
  ({ chatModels, defaults }) => ({
    chatModels: chatModels.map((model) => (isModel(ref)(model) ? next : model)),
    defaults: choicesMoved(defaults, ({ provider, model }) => provider === ref.provider && model === ref.model, {
      provider: next.providerId,
      model: next.model,
    }),
  })

/** Move the model at `from` to `to`, both counted among those of its provider. */
export function movedWithin<T extends ChatModel | EmbeddingModel>(models: readonly T[], providerId: string, from: number, to: number): T[] {
  const own = models.filter((model) => model.providerId === providerId)
  own.splice(to, 0, ...own.splice(from, 1))
  // those of other providers keep their places
  return models.map((model) => (model.providerId === providerId ? own.shift()! : model))
}
