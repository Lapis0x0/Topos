import type { InlineContext, MarkdownConfig, MarkdownParser } from "@lezer/markdown";
import { flanking } from "./flanking";

const UNDERSCORE = 95;
const OPEN = 1;
const CLOSE = 2;

/** The parts of `@lezer/markdown` its types leave out (pinned version). */
interface Internals {
  inlineNames: readonly string[];
  inlineParsers: readonly (((cx: InlineContext, next: number, pos: number) => number) | undefined)[];
}

/**
 * `*` and `_` with the CJK-friendly rule of `flanking.ts` (Topos local change,
 * P10). The library pairs emphasis marks by the identity of delimiter types it
 * does not export, so its own parser still makes the delimiter, and only the
 * sides it may open or close on are decided here.
 */
export function cjkEmphasis(base: MarkdownParser): MarkdownConfig {
  const { inlineNames, inlineParsers } = base as unknown as Internals;
  const library = inlineParsers[inlineNames.indexOf("Emphasis")];
  if (!library) throw new Error("@lezer/markdown has no Emphasis parser");
  return {
    parseInline: [
      {
        name: "Emphasis",
        parse(cx, next, pos) {
          const end = library(cx, next, pos);
          if (end < 0) return end;
          const { parts } = cx as unknown as { parts: { side: number }[] };
          const { open, close, punctuationBefore, punctuationAfter } = flanking(cx, pos, end);
          const canOpen = open && (next !== UNDERSCORE || !close || punctuationBefore);
          const canClose = close && (next !== UNDERSCORE || !open || punctuationAfter);
          parts[parts.length - 1]!.side = (canOpen ? OPEN : 0) | (canClose ? CLOSE : 0);
          return end;
        },
      },
    ],
  };
}
