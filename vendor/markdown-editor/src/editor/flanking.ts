/**
 * Whether a run of marks (`**`, `~~`, `==`) may open or close, by the
 * characters just outside it (Topos local change, P10).
 *
 * CommonMark asks for a space or punctuation outside a mark that has
 * punctuation inside. Chinese and Japanese are written without spaces, so
 * `他说**“你好”**然后` had no bold at all. Here a CJK character outside
 * counts like a space, and CJK punctuation inside like a letter: the rule of
 * markdown-cjk-friendly, which the whiteboard's typesetter follows too.
 * Text without CJK characters reads as CommonMark has it.
 */
const PUNCTUATION = /^[\p{P}\p{S}]$/u;
const SPACE = /^\s?$/;
/** Letters of the CJK scripts, their punctuation, and the full-width forms. */
const CJK =
  /^[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}\p{sc=Bopomofo}\u3000-\u303f\u30fb\u30fc\ufe30-\ufe4f\uff01-\uff60\uffe0-\uffe6]$/u;

/** What reads characters: the parser's `InlineContext`. */
interface Source {
  slice(from: number, to: number): string;
}

const charBefore = (cx: Source, pos: number) => [...cx.slice(pos - 2, pos)].pop() ?? "";
const charAfter = (cx: Source, pos: number) => [...cx.slice(pos, pos + 2)][0] ?? "";

export interface Flanking {
  open: boolean;
  close: boolean;
  /** The character before, or after, the run is punctuation: what `_` also asks. */
  punctuationBefore: boolean;
  punctuationAfter: boolean;
}

/** How the run of marks from `from` to `to` stands in its text. */
export function flanking(cx: Source, from: number, to: number): Flanking {
  const before = charBefore(cx, from);
  const after = charAfter(cx, to);
  const spaceBefore = SPACE.test(before);
  const spaceAfter = SPACE.test(after);
  const cjkBefore = CJK.test(before);
  const cjkAfter = CJK.test(after);
  const punctuationBefore = PUNCTUATION.test(before);
  const punctuationAfter = PUNCTUATION.test(after);
  return {
    open: !spaceAfter && (!punctuationAfter || cjkAfter || spaceBefore || punctuationBefore || cjkBefore),
    close: !spaceBefore && (!punctuationBefore || cjkBefore || spaceAfter || punctuationAfter || cjkAfter),
    punctuationBefore,
    punctuationAfter,
  };
}
