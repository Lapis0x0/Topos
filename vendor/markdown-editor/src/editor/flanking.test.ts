import { describe, expect, it } from "vitest";
import { dialectMarkdownParser as parser } from "./dialectParser";

/** The source of every node called `name`. */
const spans = (src: string, name: string) => {
  const out: string[] = [];
  parser.parse(src).iterate({ enter: (n) => void (n.name === name && out.push(src.slice(n.from, n.to))) });
  return out;
};

describe("marks beside CJK text (Topos local change, P10)", () => {
  it.each([
    ["他说**“你好”**然后走了", "**“你好”**"],
    ["这是**重点。**下一句", "**重点。**"],
    ["见**《论语》**一书", "**《论语》**"],
    ["用**`code`**来写", "**`code`**"],
    ["𠮷**“x”**𠮷", "**“x”**"],
    ["普通**加粗**文字", "**加粗**"],
  ])("%s is bold", (src, bold) => {
    expect(spans(src, "StrongEmphasis")).toEqual([bold]);
  });

  it("reads one star, two tildes, and marks inside marks the same way", () => {
    expect(spans("他说*“你好”*然后", "Emphasis")).toEqual(["*“你好”*"]);
    expect(spans("删掉~~“这句”~~吧", "Strikethrough")).toEqual(["~~“这句”~~"]);
    expect(spans("这***“很重要”***吧", "StrongEmphasis")).toHaveLength(1);
    expect(spans("**“甲”**和**“乙”**", "StrongEmphasis")).toEqual(["**“甲”**", "**“乙”**"]);
  });

  it("still leaves marks beside a space alone", () => {
    expect(spans("中文 ** 不是加粗 ** 中文", "StrongEmphasis")).toEqual([]);
    expect(spans("**“没有结束", "StrongEmphasis")).toEqual([]);
  });

  it("reads text without CJK as CommonMark does", () => {
    expect(spans('a**"foo"**b', "StrongEmphasis")).toEqual([]);
    expect(spans("snake_case_name and foo_bar_", "Emphasis")).toEqual([]);
    expect(spans("_a_ and *b*", "Emphasis")).toEqual(["_a_", "*b*"]);
    expect(spans("*foo**bar**baz*", "Emphasis")).toHaveLength(1);
  });
});
