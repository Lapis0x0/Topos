/** The folders a project is about. */
export interface ProjectScope {
  enabled: boolean
  include: string[]
  exclude: string[]
}

/**
 * A project: a set of conversations with the folders they are about and the
 * agent they start with. Which conversations belong to it is recorded on the
 * conversations (`ConversationEntry.projectId`), not here. CLI agents use
 * their own tools, so the folders guide them and do not confine them.
 */
export interface ChatProject {
  id: string
  name: string
  /** A Lucide icon name (`platform/icon-paths.ts`). */
  icon?: string
  /** A name of the palette, or a color of the person's own as `#rrggbb` (projectAppearance.ts). */
  color?: string
  workspaceScope: ProjectScope
  /** A serialized `AgentRef`; without one, the agent in use. */
  defaultAgent?: string
  createdAt: number
  updatedAt: number
}

export const findChatProject = (projects: readonly ChatProject[] | undefined, projectId: string | undefined | null): ChatProject | null =>
  (projectId && projects?.find((project) => project.id === projectId)) || null
