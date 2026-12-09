/**
 * GitHub callout (alert) recognition. A callout is a blockquote whose first
 * content line is exactly `[!TYPE]` — one of the five GitHub types, alone on the
 * line (nothing after `]` but whitespace). Anything else is a plain blockquote.
 *
 * Pure (unit-tested; an `EditorView` can't be built in node — see CLAUDE.md).
 * The live-preview layer (`livePreview.ts`) strips the blockquote `> ` marker
 * from the first line and passes the remaining content here.
 */
export const CALLOUT_TYPES = ["note", "tip", "important", "warning", "caution"] as const;
export type CalloutType = (typeof CALLOUT_TYPES)[number];

// Topos local change (P4, Obsidian callouts): the marker is Obsidian's
// `[!keyword]`, optionally followed by ONE fold suffix glued to the `]` and then
// a title after white space (`> [!info]- My title`). Any keyword is a callout;
// `CALLOUT_FAMILY` maps Obsidian's keywords onto the five types above, which
// stay the one registry of colours and icons, and an unknown keyword is drawn as
// a note. Nothing folds on the suffix. `[!note]--` and `[!note]-x` are not
// callouts (no white space before the title).
const CALLOUT_RE = /^\s*\[!([^\]\s]+)\]([-+])?(?:[ \t]+(.*?))?\s*$/;

/** Obsidian's callout keywords (and aliases) → the type they are drawn as. */
const CALLOUT_FAMILY: Readonly<Record<string, CalloutType>> = {
  note: "note", info: "note", todo: "note", quote: "note", cite: "note",
  tip: "tip", hint: "tip", success: "tip", check: "tip", done: "tip", abstract: "tip", summary: "tip", tldr: "tip",
  important: "important", example: "important", question: "important", help: "important", faq: "important",
  warning: "warning", attention: "warning",
  caution: "caution", failure: "caution", fail: "caution", missing: "caution", danger: "caution", error: "caution", bug: "caution",
};

/** The fold suffix as written (`-` / `+`), or null. Part of the marker only: nothing folds on it. */
export type CalloutSuffix = "-" | "+" | null;

/** A callout's marker, read. */
export interface Callout {
  /** The type it is drawn as. */
  type: CalloutType;
  /** The keyword as written, lower-cased (`info` for `[!INFO]`). */
  keyword: string;
  suffix: CalloutSuffix;
  /** The title written after the marker, or null. */
  title: string | null;
}

/** The callout a blockquote's first content line starts, or null if it is not a callout. */
export function parseCallout(firstLineText: string): Callout | null {
  const m = CALLOUT_RE.exec(firstLineText);
  if (!m) return null;
  const keyword = m[1].toLowerCase();
  return {
    type: CALLOUT_FAMILY[keyword] ?? "note",
    keyword,
    suffix: (m[2] as CalloutSuffix | undefined) ?? null,
    title: m[3] ? m[3] : null,
  };
}

/** The callout type of a blockquote's first content line, or null if not a callout. */
export function parseCalloutType(firstLineText: string): CalloutType | null {
  return parseCallout(firstLineText)?.type ?? null;
}

/** The header's title: the written title, else the keyword capitalised (`Info`); for a bare type, its name. */
export function calloutTitle(callout: CalloutType | Callout): string {
  if (typeof callout !== "string" && callout.title) return callout.title;
  const word = typeof callout === "string" ? callout : callout.keyword;
  return word.charAt(0).toUpperCase() + word.slice(1);
}
