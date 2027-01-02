import type { AssistantIcon as Icon } from '../../../core/assistants/types.ts'
import { getCliRuntimeDescriptor } from '../../../core/cli-runtime/registry.ts'
import { ObsidianIcon } from '../../common/ObsidianIcon.tsx'

/** The icon the person gave an assistant, else Topos's mark. */
export function AssistantIcon({ icon }: { icon?: Icon }) {
  if (icon?.type === 'emoji') return <span aria-hidden="true">{icon.value}</span>
  if (icon) return <ObsidianIcon name={icon.value} />
  return (
    <img
      className="topos-agent-agent-picker-logo"
      src={getCliRuntimeDescriptor('topos').icon.src}
      alt=""
      draggable={false}
      data-provider="topos"
    />
  )
}
