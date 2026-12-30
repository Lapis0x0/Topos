import { Facet } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { readScalar, type Prop } from "./frontmatterProps";

/**
 * How a property's value READS while it is not being edited (Topos): what kind
 * of value it is, the items of a list, and the links in it. Display only — the
 * bytes and the part editor know nothing of it.
 */

export type PropKind = "text" | "list" | "tags" | "date" | "number" | "checkbox";

/** The items of a list written as an indented or flush `- item` block or as `[a, b]`; null for anything else. */
export function listItems(prop: Prop, source: string): string[] | null {
  if (prop.editable) {
    if (prop.quote !== null || !/^\[[^[\]{}"'#]*\]$/.test(prop.value)) return null;
    return prop.value
      .slice(1, -1)
      .split(",")
      .map((item) => item.trim())
      .filter((item) => item !== "");
  }
  const lines = source.slice(prop.valueFrom, prop.linesTo).split("\n").filter((line) => line.trim() !== "");
  const items: string[] = [];
  let indent: string | undefined;
  for (const line of lines) {
    const match = /^(\s*)-\s+(\S.*)$/.exec(line);
    if (!match || (indent !== undefined && match[1] !== indent)) return null;
    indent = match[1];
    const written = match[2].trim();
    // a map, a nested list, a comment: more than a list of words, so shown as written
    const read = readScalar(written);
    if (!read || (read.style === null && /^[[{&*!|>#-]|:\s|:$|\s#/.test(written))) return null;
    items.push(read.text);
  }
  return items.length > 0 ? items : null;
}

export function propKind(prop: Prop, items: readonly string[] | null): PropKind {
  if (/^tags?$/i.test(prop.key)) return "tags";
  if (items) return "list";
  if (prop.quote !== null) return "text";
  if (/^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?.*)?$/.test(prop.value)) return "date";
  if (/^-?\d+(?:\.\d+)?$/.test(prop.value)) return "number";
  if (/^(?:true|false)$/.test(prop.value)) return "checkbox";
  return "text";
}

/** Is the whole text one web address? */
export const isWebAddress = (text: string): boolean => /^https?:\/\/[^\s<>"]+$/i.test(text);

/**
 * A syntax's own reading of a value or list item, such as a wikilink: the
 * element to show for it, or null to leave it to the next one. The element
 * handles its own pointer: the block does not see a `mousedown` it stops.
 */
export type PropertyTextRenderer = (text: string, view: EditorView) => HTMLElement | null;
export const propertyText = Facet.define<PropertyTextRenderer>();

