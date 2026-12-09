import { describe, expect, it } from "vitest";
import { EditorState } from "@codemirror/state";
import { ensureSyntaxTree } from "@codemirror/language";
import type { MarkdownConfig } from "@lezer/markdown";
import { buildEditorState } from "./base";
import { reconfigureSyntax, type MarkdownSyntax } from "./syntaxExtension";

// Topos local change: the host's syntax extension point.

const bang: MarkdownConfig = {
  defineNodes: ["Bang"],
  parseInline: [
    {
      name: "Bang",
      parse(cx, next, pos) {
        if (next !== 33 /* ! */ || cx.char(pos + 1) !== 33) return -1;
        return cx.addElement(cx.elt("Bang", pos, pos + 2));
      },
      before: "Link",
    },
  ],
};

const bangSyntax: MarkdownSyntax = { id: "bang", parser: bang };

function nodeNames(state: EditorState): string[] {
  const names: string[] = [];
  ensureSyntaxTree(state, state.doc.length, 5000)!.iterate({ enter: (n) => void names.push(n.name) });
  return names;
}

describe("host syntax extension point", () => {
  it("adds the syntax's nodes to the editor's grammar", () => {
    const state = buildEditorState({ doc: "a !! b", syntax: [bangSyntax] }, {});
    expect(nodeNames(state)).toContain("Bang");
  });

  it("leaves the grammar alone without syntaxes", () => {
    const state = buildEditorState({ doc: "a !! b" }, {});
    expect(nodeNames(state)).not.toContain("Bang");
  });

  it("adds and removes a syntax on a live state", () => {
    const plain = buildEditorState({ doc: "a !! b" }, {});
    const added = plain.update(reconfigureSyntax(plain, [bangSyntax])).state;
    expect(nodeNames(added)).toContain("Bang");
    const removed = added.update(reconfigureSyntax(added, [])).state;
    expect(nodeNames(removed)).not.toContain("Bang");
    expect(removed.doc.toString()).toBe("a !! b");
  });
});

describe("host syntax in renderHTML and createMarkdownParser (Topos local change)", () => {
  const rendered: MarkdownSyntax = {
    id: "bang",
    parser: bang,
    render: { Bang: (node, h) => `<mark data-from="${node.from}">${h.escape(h.text(node))}</mark>` },
  };

  it("renders the syntax's nodes with its renderer, inside ordinary markup", async () => {
    const { renderHTML } = await import("./render/renderHtml");
    expect(renderHTML("*a* !! <b>", { syntax: [rendered] })).toBe('<p><em>a</em> <mark data-from="4">!!</mark> &lt;b&gt;</p>\n');
    expect(renderHTML("*a* !! <b>")).toBe("<p><em>a</em> !! &lt;b&gt;</p>\n");
  });

  it("parses outside an editor with the syntax", async () => {
    const { createMarkdownParser } = await import("./syntaxExtension");
    const names: string[] = [];
    createMarkdownParser([bangSyntax]).parse("x !! y").iterate({ enter: (n) => void names.push(n.name) });
    expect(names).toContain("Bang");
  });
});
