import { describe, expect, it } from "vitest";
import {
  buildKanjiArticleMarkdown,
  buildVerticalArticleMarkdown,
  parseKanjiArticleSections,
  parseKanjiEntries,
} from "../../src/lib/japanese-article-tools";

describe("Japanese article authoring helpers", () => {
  it("parses reading rows and Kanji that do not have a reading", () => {
    expect(parseKanjiEntries("岩 | いわ\n石\tいし\n嵒\n欠落")).toEqual({
      entries: [
        { character: "岩", reading: "いわ" },
        { character: "石", reading: "いし" },
        { character: "嵒", reading: "" },
        { character: "欠落", reading: "" },
      ],
      invalidLines: [],
    });
  });

  it("creates canonical Kanji Markdown and keeps compounds as ordinary text", () => {
    const markdown = buildKanjiArticleMarkdown({
      sectionHeading: "いわ",
      singleEntries: "岩 | いわ\n嵒",
      compoundEntries: "岩石・砂岩\n礁：かくれいわ",
      notes: "岩石や砂に関する語。",
    });

    expect(markdown).toContain("## いわ\n\n### 【一字】");
    expect(markdown).toContain("| 岩 | いわ |");
    expect(markdown).toContain("| 嵒 |  |");
    expect(markdown).toContain("### 【熟語】\n\n岩石・砂岩");
    expect(markdown).toContain("岩石や砂に関する語。");
    expect(markdown).not.toContain(":::vertical");
  });

  it("escapes backslashes and table separators in generated cells", () => {
    const markdown = buildKanjiArticleMarkdown({
      sectionHeading: "いわ",
      singleEntries: "岩\\石 | 音 | 訓",
      compoundEntries: "",
    });

    expect(markdown).toContain("| 岩\\\\石 | 音、訓 |");
  });

  it("loads canonical Atlas sections with exact replacement ranges", () => {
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
      format: "canonical",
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

  it("loads legacy public-page items, blank readings, prose compounds, and separators", () => {
    const source = [
      "## 岩石・砂",
      "",
      "### いわ",
      "",
      "#### 【一字】",
      "",
      "| 岩 | いわ |  |",
      "| --- | --- | --- |",
      "| 巌 | いわお |",
      "| 嵒 |",
      "",
      "#### 【熟語】",
      "",
      "岩石・砂岩",
      "",
      "---",
      "",
      "### いし",
      "",
      "#### 【一字】",
      "",
      "| 石 | いし |",
      "| --- | --- |",
      "| 礫 | こいし | つぶて |",
      "",
      "#### 【熟語】",
      "",
      "石英・岩石",
      "",
      "---",
      "",
      "©2024 Atlasez",
    ].join("\n");
    const sections = parseKanjiArticleSections(source);

    expect(sections).toHaveLength(2);
    expect(sections[0]).toMatchObject({
      heading: "いわ",
      format: "legacy",
      singleEntries: "岩 | いわ | \n巌 | いわお\n嵒",
      compoundEntries: "岩石・砂岩",
      separatorAfter: true,
    });
    expect(sections[1]).toMatchObject({
      heading: "いし",
      format: "legacy",
      singleEntries: "石 | いし\n礫 | こいし | つぶて",
      compoundEntries: "石英・岩石",
      separatorAfter: false,
    });
    expect(source.slice(sections[0].start, sections[0].end)).toContain("---");
    expect(source.slice(sections[1].end)).toMatch(/^---\n\n©2024/u);
  });

  it("writes legacy item blocks with their original hierarchy and table shape", () => {
    const markdown = buildKanjiArticleMarkdown({
      sectionHeading: "いわ",
      singleEntries: "岩 | いわ\n嵒",
      compoundEntries: "岩石・砂岩",
      format: "legacy",
      separatorAfter: true,
    });

    expect(markdown).toContain("### いわ\n\n#### 【一字】");
    expect(markdown).toContain(
      "| --- | --- | --- |\n| 岩 | いわ |  |\n| 嵒 |  |  |",
    );
    expect(markdown).toContain("#### 【熟語】\n\n岩石・砂岩\n\n---");
    expect(markdown).not.toMatch(/^## いわ$/mu);
  });

  it("leaves unsupported sections out of the structured loader", () => {
    const sections = parseKanjiArticleSections(
      "## 概要\n\n:::note\n説明\n:::\n\n## いわ\n\n### 【一字】\n\n| 漢字 | 読み |\n| --- | --- |\n| 岩 | いわ |",
    );

    expect(sections[0]?.error).toContain("対応していない");
    expect(sections[1]?.error).toBeUndefined();
  });

  it("inserts standard Markdown and leaves vertical display to the current site", () => {
    expect(
      buildVerticalArticleMarkdown(
        "kobun",
        "昔（むかし）の話。\n竹取の翁ありけり。",
      ),
    ).toBe("### 本文\n\n昔（むかし）の話。\n竹取の翁ありけり。");
    expect(
      buildVerticalArticleMarkdown("kanbun", "子曰く。\n学びて時に之を習う。"),
    ).toBe("### 本文\n\n子曰く。\n学びて時に之を習う。");
  });

  it("rejects empty sections and passages", () => {
    expect(() =>
      buildKanjiArticleMarkdown({
        sectionHeading: "いわ",
        singleEntries: "",
        compoundEntries: "",
      }),
    ).toThrow("一字・熟語・説明");
    expect(() => buildVerticalArticleMarkdown("kobun", "  ")).toThrow(
      "本文を入力してください",
    );
  });
});
