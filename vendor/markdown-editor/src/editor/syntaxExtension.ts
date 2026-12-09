import { Compartment, Facet, type EditorState, type Extension, type TransactionSpec } from "@codemirror/state";
import type { LanguageDescription } from "@codemirror/language";
import type { MarkdownExtension } from "@lezer/markdown";
import type { CompletionSource } from "@codemirror/autocomplete";
import { markdownSupport } from "./markdownSupport";
import type { SyntaxNode } from "@lezer/common";
import type { MarkdownParser } from "@lezer/markdown";
import { dialectBase, dialectExtensions } from "./dialectParser";

/**
 * A Markdown syntax the host adds to the editor (Topos local change, see the
 * package README): how it parses, and how it shows.
 *
 * The parser part joins the editor's own grammar (CommonMark, GFM and the
 * built-in dialects), so the syntax's nodes appear in the same syntax tree the
 * live preview, folding and structure keys read. The extensions part renders
 * or acts on those nodes. Table cells and other nested editors keep the
 * built-in grammar.
 */
export interface MarkdownSyntax {
  /** Stable identity of the syntax, for diagnostics. */
  readonly id: string;
  /** Lezer Markdown extension that adds the syntax's nodes to the grammar. */
  readonly parser?: MarkdownExtension;
  /** CodeMirror extensions that render or act on those nodes, installed in every mode. */
  readonly extensions?: Extension;
  /**
   * Completions the syntax offers. Asked before the editor's own link
   * completion; the first source that answers wins.
   */
  readonly completion?: CompletionSource;
  /**
   * How `renderHTML` writes the syntax's nodes, by node name. Each renderer
   * returns HTML; it must escape document text (`helpers.escape`) and may
   * render inline children with `helpers.inline`. A node without a renderer
   * is written as its text.
   */
  readonly render?: Readonly<Record<string, SyntaxRenderer>>;
}

/** Writes one node of a host syntax as HTML (see `MarkdownSyntax.render`). */
export type SyntaxRenderer = (node: SyntaxNode, helpers: RenderHelpers) => string;

/** What a `SyntaxRenderer` can use from the renderer. */
export interface RenderHelpers {
  /** The document source of a node. */
  text(node: { from: number; to: number }): string;
  /** The inline content of `node` between `from` and `to`, rendered (children included). */
  inline(node: SyntaxNode, from: number, to: number): string;
  /** HTML-escape text. */
  escape(text: string): string;
}

/**
 * A bare Markdown parser with the editor's grammar plus the given syntaxes:
 * for code that reads Markdown outside an editor (indexing, rendering).
 * Pure; safe in Node.
 */
export function createMarkdownParser(syntax: readonly MarkdownSyntax[] = []): MarkdownParser {
  return (dialectBase.parser as MarkdownParser).configure([...dialectExtensions, ...syntax.flatMap((s) => (s.parser ? [s.parser] : []))]);
}

/** The host syntaxes' completion sources, read by the editor's one autocompletion (`linkComplete.ts`). */
export const syntaxCompletionSources = Facet.define<CompletionSource>();

type CodeLanguages = readonly LanguageDescription[] | undefined;

const syntaxCompartment = new Compartment();

/** The host's code-block languages, remembered so a syntax change can rebuild the language with them. */
const codeLanguagesFacet = Facet.define<CodeLanguages, CodeLanguages>({ combine: (values) => values[0] });

function syntaxContent(codeLanguages: CodeLanguages, syntax: readonly MarkdownSyntax[]): Extension {
  const parsers = syntax.flatMap((s) => (s.parser ? [s.parser] : []));
  return [
    markdownSupport(codeLanguages, parsers),
    syntax.map((s) => s.extensions ?? []),
    syntax.flatMap((s) => (s.completion ? [syntaxCompletionSources.of(s.completion)] : [])),
  ];
}

/** The editor's Markdown language plus the host's syntaxes, reconfigurable with `reconfigureSyntax`. */
export function syntaxExtensions(codeLanguages: CodeLanguages, syntax: readonly MarkdownSyntax[]): Extension {
  return [codeLanguagesFacet.of(codeLanguages), syntaxCompartment.of(syntaxContent(codeLanguages, syntax))];
}

/** A transaction that replaces the state's host syntaxes with `syntax`; the document is reparsed. */
export function reconfigureSyntax(state: EditorState, syntax: readonly MarkdownSyntax[]): TransactionSpec {
  return { effects: syntaxCompartment.reconfigure(syntaxContent(state.facet(codeLanguagesFacet), syntax)) };
}
