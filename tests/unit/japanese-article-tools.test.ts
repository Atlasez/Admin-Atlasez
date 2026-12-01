import { describe, expect, it } from "vitest";
import {
  buildKanjiArticleMarkdown,
  buildVerticalArticleMarkdown,
  parseKanjiArticleSections,
  parseKanjiEntries,
} from "../../src/lib/japanese-article-tools";

describe("Japanese article authoring helpers", () => {
  it("parses one dictionary entry per line and reports incomplete rows", () => {
    expect(parseKanjiEntries("岩 | いわ\n石\tいし\n欠落")).toEqual({
      entries: [
        { character: "岩", reading: "いわ" },
        { character: "石", reading: "いし" },
      ],
      invalidLines: ["欠落"],
    });
  });

  it("creates Kanji dictionary Markdown using the Atlas subsection headings", () => {
    const markdown = buildKanjiArticleMarkdown({
      sectionHeading: "いわ",
      singleEntries: "岩 | いわ",
      compoundEntries: "岩石 | がんせき",
      notes: "岩石や砂に関する語。",
    });

    expect(markdown).toContain("## いわ\n\n### 【一字】");
    expect(markdown).toContain("### 【熟語】");
    expect(markdown).toContain("| 岩 | いわ |");
    expect(markdown).toContain("| 岩石 | がんせき |");
    expect(markdown).toContain("岩石や砂に関する語。");
  });

  it("escapes backslashes and table separators in generated cells", () => {
    const markdown = buildKanjiArticleMarkdown({
      sectionHeading: "いわ",
      singleEntries: "岩\\石 | 音 | 訓",
      compoundEntries: "",
    });

    expect(markdown).toContain("| 岩\\\\石 | 音 \\| 訓 |");
  });

  it("loads Atlas Kanji article sections with exact replacement ranges", () => {
    const source = [
      "## いわ",
      "",
      "### 【一字】",
      "",
      "| 漢字 | 読み |",
      "| --- | --- |",
      "| 岩 | いわ |",
      "",
      "## いし",
      "",
      "### 【一字】",
      "",
      "| 漢字 | 読み |",
      "| --- | --- |",
      "| 石 | いし |",
      "",
    ].join("\n");
    const sections = parseKanjiArticleSections(source);

    expect(sections).toHaveLength(2);
    expect(sections[0]).toMatchObject({
      heading: "いわ",
      singleEntries: "岩 | いわ",
      compoundEntries: "",
    });
    expect(sections[1]).toMatchObject({
      heading: "いし",
      singleEntries: "石 | いし",
      compoundEntries: "",
    });
    expect(source.slice(sections[1].start, sections[1].end)).toMatch(
      /^## いし/u,
    );
  });

  it("keeps unsupported article sections out of the structured loader", () => {
    const sections = parseKanjiArticleSections(
      "## 概要\n\n:::note\n説明\n:::\n\n## いわ\n\n### 【一字】\n\n| 漢字 | 読み |\n| --- | --- |\n| 岩 | いわ |",
    );

    expect(sections[0]?.error).toContain("対応していない");
    expect(sections[1]?.error).toBeUndefined();
  });

  it("adds a labeled vertical directive and avoids closing fence collisions", () => {
    expect(buildVerticalArticleMarkdown("kobun", "｜昔《むかし》の話。")).toBe(
      ":::vertical[古文]\n\n｜昔《むかし》の話。\n\n:::",
    );
    expect(buildVerticalArticleMarkdown("kanbun", "本文\n:::\n続き")).toBe(
      "::::vertical[漢文]\n\n本文\n:::\n続き\n\n::::",
    );
  });

  it("rejects empty entries and passages that contain both close fences", () => {
    expect(() =>
      buildKanjiArticleMarkdown({
        sectionHeading: "いわ",
        singleEntries: "",
        compoundEntries: "",
      }),
    ).toThrow("一字・熟語・説明");
    expect(() => buildVerticalArticleMarkdown("kobun", ":::\n::::")).toThrow(
      "本文に ::: と :::: だけの行",
    );
  });
});
