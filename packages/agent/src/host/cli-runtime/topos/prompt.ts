import type { FileSystem } from '@topos/core/host'
import type { Assistant, AssistantSettings } from '../../../core/assistants/types.ts'
import { type EnabledSkill, enabledSkills, loadSkills } from './skills.ts'
import { type Memory, readMemory } from './memory.ts'

const INSTRUCTION_FILES = ['AGENTS.md', 'CLAUDE.md']
const MAX_INSTRUCTIONS = 32 * 1024

const BEHAVIOR = `You are an assistant in Topos, an app for notes and whiteboards. You work in the person's vault: a folder of Markdown notes, .yoloboard whiteboards and other files.
- Format your responses in Markdown, with [[links]] to notes of the vault.
- Write math with $...$ and $$...$$, the opening and closing $$ on lines of their own. Do not use \\(...\\) or \\[...\\].
- Always reply in the language of the user's message.
- The chat shows the user every tool call, so report what you found or changed rather than narrating the calls.
- Never claim an action succeeded without a successful tool result.
- Use what is in the conversation already before reading a file again.
- Messages may start with <topos_environment_context>: what the user has open and the time, added by the app. It is not something they wrote; use it when it matters, and do not mention it.`

const ASK = `<mode>
You are in Ask mode: you can read, search and look things up, but not change files or run commands. If the user wants that, tell them to switch to Agent mode.
</mode>`

export interface PromptInput {
  fs: FileSystem
  vault: string
  assistant: Assistant
  settings: AssistantSettings
  askMode: boolean
}

export async function buildSystemPrompt({ fs, vault, assistant, settings, askMode }: PromptInput): Promise<string> {
  const [skills, memory, instructions] = await Promise.all([
    loadSkills(fs),
    readMemory(fs, assistant, settings.assistants),
    assistant.projectInstructions ? readInstructions(fs) : null,
  ])
  return [
    BEHAVIOR,
    `The vault is the folder ${vault}. Commands run there, and relative paths are relative to it.`,
    assistant.systemPrompt.trim() && `<assistant_instructions>\n${assistant.systemPrompt.trim()}\n</assistant_instructions>`,
    instructions,
    ...memorySections(memory),
    ...skillSections(enabledSkills(skills, assistant, settings)),
    askMode && ASK,
  ]
    .filter(Boolean)
    .join('\n\n')
}

/** A skill the person picked for a message, with that message. */
export const renderSelectedSkills = (skills: readonly { name: string; path: string; body: string }[]): string =>
  `<user_selected_skills>\n${skills.map(renderSkill).join('\n')}\n</user_selected_skills>`

const renderSkill = ({ name, path, body }: { name: string; path: string; body: string }) =>
  `<skill name=${JSON.stringify(name)} path=${JSON.stringify(path)}>\n${body}\n</skill>`

function skillSections(skills: readonly EnabledSkill[]): string[] {
  const always = skills.filter(({ loadMode }) => loadMode === 'always')
  const lazy = skills.filter(({ loadMode }) => loadMode === 'lazy')
  return [
    ...(lazy.length
      ? [
          `<available_skills>\n${lazy.map(({ name, description, path }) => `- name: ${name} | description: ${description} | path: ${path}`).join('\n')}\n</available_skills>\nWhen a task fits one of these skills, read its file first and follow it. Paths in a skill are relative to its folder. Skills in <always_on_skills> or <user_selected_skills> are already loaded.`,
        ]
      : []),
    ...(always.length ? [`<always_on_skills>\n${always.map(renderSkill).join('\n')}\n</always_on_skills>`] : []),
  ]
}

function memorySections({ folders, global, own }: Memory): string[] {
  const known = [global && `<global>\n${global}\n</global>`, own && `<assistant>\n${own}\n</assistant>`].filter(Boolean)
  return [
    ...(known.length ? [`<memory>\n${known.join('\n\n')}\n</memory>`] : []),
    `<memory_rules>
Memory is for durable facts that do not belong in a note: who the user is, how they want you to work, and context that must survive across conversations.
- Location: \`${folders.global}/\` applies to every assistant; \`${folders.own}/\` only to this one. Facts private to this assistant go there, everything else goes to global.
- Layout: each folder holds a MEMORY.md index plus one file per fact. You see the indexes above in full; you do not see the files. Index line: \`- [Title](file.md) — when to open me\`.
- Read: at the start of a task, if an index line looks relevant, read that file before acting. Never rely on the index line alone.
- Write: one fact per file, frontmatter \`name\` (kebab-case, equals the filename) and \`description\` (one sentence). Say why a preference exists so it can be applied to new situations. Link related facts with [[name]].
- Before adding, check the index for an entry on the same subject and update it instead. Delete a file and its index line when it is wrong or obsolete.
- Write absolute dates, never relative ones. Do not record what a note already says; point at the note.
- Every add, rename, or delete of a fact file updates MEMORY.md in the same turn.
</memory_rules>`,
  ]
}

async function readInstructions(fs: FileSystem): Promise<string | null> {
  const parts: string[] = []
  for (const name of INSTRUCTION_FILES) {
    if ((await fs.stat(name))?.kind !== 'file') continue
    const text = new TextDecoder().decode(await fs.read(name)).trim()
    if (text) parts.push(`## ${name}\n\n${text}`)
  }
  if (parts.length === 0) return null
  const text = parts.join('\n\n')
  const shown = text.length > MAX_INSTRUCTIONS ? `${text.slice(0, MAX_INSTRUCTIONS)}\n\n[The rest is left out: it is too long.]` : text
  return `The user keeps instructions for this vault. Follow them alongside this prompt; what they ask for now comes first.\n\n${shown}`
}
