/** A skill the CLI has, as it is offered in the `/` menu. */
export interface LiteSkillEntry {
  name: string
  description: string
  path: string
}

/** `code-review` as `Code Review`. */
export const humanizeSkillName = (name: string): string =>
  name
    .trim()
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
