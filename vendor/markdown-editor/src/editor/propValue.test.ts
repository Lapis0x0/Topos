import { describe, expect, it } from "vitest";
import { parseProps } from "./frontmatterProps";
import { isWebAddress, listItems, propKind } from "./propValue";

function read(...lines: string[]) {
  const doc = ["---", ...lines, "---", ""].join("\n");
  const prop = parseProps(doc)!.props[0];
  const items = listItems(prop, doc);
  return { items, kind: propKind(prop, items) };
}

describe("a property's value at rest", () => {
  it("reads a block list and an inline one as their items", () => {
    expect(read("author:", '  - "[[数字生命卡兹克]]"', "  - Ann")).toEqual({ items: ["[[数字生命卡兹克]]", "Ann"], kind: "list" });
    expect(read("tags: [a, b]")).toEqual({ items: ["a", "b"], kind: "tags" });
  });

  it("leaves what is more than a list of words as written", () => {
    expect(read("a:", "  - b: c").items).toBeNull();
    expect(read("a:", "  - b", "    - c").items).toBeNull();
    expect(read("a:", "  b: c").items).toBeNull();
    expect(read("a: |", "  - text").items).toBeNull();
    expect(read('a: "[b]"').items).toBeNull();
  });

  it("tells the kinds of a single value apart", () => {
    expect(read("a: 2026-01-07").kind).toBe("date");
    expect(read('a: "2026-01-07"').kind).toBe("text");
    expect(read("a: 42").kind).toBe("number");
    expect(read("a: true").kind).toBe("checkbox");
    expect(read("tags:").kind).toBe("tags");
    expect(read("a: words").kind).toBe("text");
  });

  it("knows a web address from text that has one", () => {
    expect(isWebAddress("https://mp.weixin.qq.com/s/a_-E")).toBe(true);
    expect(isWebAddress("see https://a.b")).toBe(false);
    expect(isWebAddress("javascript:alert(1)")).toBe(false);
  });
});
