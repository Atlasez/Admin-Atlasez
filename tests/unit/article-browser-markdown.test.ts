/* @vitest-environment jsdom */

import { describe, expect, it, vi } from "vitest";
import {
  hydrateTikzDiagrams,
  renderArticleMarkdown,
} from "../../src/lib/article-browser-markdown.mjs";

describe("browser article Markdown renderer", () => {
  it("renders the same core Markdown, directives, tables, and KaTeX path used by articles", async () => {
    const html = await renderArticleMarkdown(
      "## 見出し\n\n:::prop 命題 {#p}\n\n本文 $\\R$\n\n:::\n\n| a | b |\n|---|---|\n| 1 | 2 |",
    );
    expect(html).toContain("<h2>見出し</h2>");
    expect(html).toContain('class="article-directive prop"');
    expect(html).toContain('id="p"');
    expect(html).toContain("<table>");
    expect(html).toContain('class="katex"');
  });

  it("renders vertical Japanese article blocks and ruby in the editor preview", async () => {
    const html = await renderArticleMarkdown(
      [
        ":::vertical[古文]",
        "",
        "｜昔《むかし》、竹取の翁ありけり。",
        "",
        ":::",
        "",
        ":::vertical[漢文]",
        "",
        "子曰く。",
        "",
        ":::",
      ].join("\n"),
      { katex: false },
    );

    expect(html).toContain(
      '<section class="article-vertical article-vertical-kobun" data-directive="vertical" data-writing-mode="kobun">',
    );
    expect(html).toContain(
      '<div class="article-vertical-body" role="region" aria-label="古文の縦書き本文。横にスクロールできます。" tabindex="0">',
    );
    expect(html).toContain("<ruby>昔<rt>むかし</rt></ruby>");
    expect(html).toContain(
      '<section class="article-vertical article-vertical-kanbun" data-directive="vertical" data-writing-mode="kanbun">',
    );
  });

  it("renders inline math in directive frame titles", async () => {
    const html = await renderArticleMarkdown(
      ":::defi 定義 $G$ の単位元 {#group-unit}\n\n本文\n\n:::",
    );
    expect(html).toContain('class="thmtitle"');
    expect(html).toContain('class="katex"');
    expect(html).toContain("data-authored-statement-title");
  });

  it("renders Kanji entry sections in paired columns and groups repeated readings", async () => {
    const html = await renderArticleMarkdown(
      [
        "## やせる",
        "",
        "### 【一字】",
        "",
        "| 漢字 | 読み |",
        "| --- | --- |",
        "| 痩 | や-せる |",
        "| 毀 | や-せる |",
        "",
        "### 【熟語】",
        "",
        "熟語の例",
        "",
        "## 次の項目",
        "",
        "本文",
      ].join("\n"),
      { katex: false },
    );

    expect(html).toContain('<div class="kanji-entry-grid">');
    expect(html).toContain('class="kanji-entry-column kanji-entry-single"');
    expect(html).toContain('class="kanji-entry-column kanji-entry-compound"');
    expect(html).toContain('class="kanji-character-table"');
    expect(html).toContain('rowspan="2"');
    expect(html).not.toContain("<td></td>");
    expect(html).toContain("熟語の例");
    expect(html).toContain("<h2>次の項目</h2>");
  });

  it("uses a selected custom preset while keeping its source marker out of HTML", async () => {
    const html = await renderArticleMarkdown(
      "<!-- math-preset: custom-1 -->\n<!-- math-custom-preset: custom-1 -->\n\\newcommand{\\RR}{\\mathbb{R}}\n<!-- /math-custom-preset -->\n\n$\\RR$",
      { customPresets: { "custom-1": { macros: { "\\RR": "\\mathbb{R}" } } } },
    );
    expect(html).not.toContain("math-preset");
    expect(html).toContain('class="katex"');
  });

  it("keeps Japanese prose after strong emphasis from exposing Markdown markers", async () => {
    const html = await renderArticleMarkdown(
      "**Euclid整域(Euclidean domain)**という定義",
    );
    expect(html).toContain(
      "<strong>Euclid整域(Euclidean domain)</strong>という定義",
    );
    expect(html).not.toContain("**Euclid整域");
  });

  it("renders folding directives as collapsible details and typesets math in titles", async () => {
    const html = await renderArticleMarkdown(
      [
        ":::prop $G$ の群 {#group}",
        "",
        "本文",
        "",
        ":::folding 補足 $x$",
        "",
        "中身 $x$",
        "",
        ":::",
        "",
        ":::",
      ].join("\n"),
    );

    expect(html).toContain(
      '<details class="folding" data-directive="folding">',
    );
    expect(html).toContain("<summary>補足");
    expect(html).toContain('class="folding-content"');
    expect(html.match(/class="katex"/g)?.length).toBeGreaterThanOrEqual(3);
  });

  it("keeps explicit folding-title emphasis without making plain titles bold", async () => {
    const html = await renderArticleMarkdown(
      [
        ":::folding **重要な補足**",
        "",
        "本文",
        "",
        ":::",
        "",
        ":::folding 通常の補足",
        "",
        "本文",
        "",
        ":::",
      ].join("\n"),
      { katex: false },
    );

    expect(html).toContain("<summary><strong>重要な補足</strong></summary>");
    expect(html).toContain("<summary>通常の補足</summary>");
    expect(html).not.toContain(
      "<summary><strong>通常の補足</strong></summary>",
    );
  });

  it("continues ordered-list numbering across a display-math block", async () => {
    const html = await renderArticleMarkdown(
      [
        "1. 最初の項目",
        "2. 次の項目",
        "",
        "$$",
        "x = y",
        "$$",
        "",
        "1. 数式の後の項目",
      ].join("\n"),
      { katex: false },
    );

    expect(html).toContain('<ol start="3">');
    expect(html).toContain("<li>数式の後の項目</li>");
  });

  it("renders proof and supplement directives as interactive details", async () => {
    const html = await renderArticleMarkdown(
      [
        ":::proof",
        "",
        "証明本文",
        "",
        ":::",
        "",
        ":::supp 補足",
        "",
        "補足本文",
        "",
        ":::",
      ].join("\n"),
    );

    expect(html).toContain(
      '<details class="proof-details folding" data-directive="proof" open>',
    );
    expect(html).toContain(
      '<details class="supp-details" data-directive="supp">',
    );
    expect(html).toContain('class="supp-details-inner"');
  });

  it("turns TikZ fences into stable live-preview placeholders", async () => {
    const html = await renderArticleMarkdown(
      [
        "## 図",
        "",
        "```tikz",
        "\\begin{tikzpicture}\\draw (0,0)--(1,0);\\end{tikzpicture}",
        "```",
      ].join("\n"),
    );
    expect(html).toContain('class="tikz-diagram tikz-diagram-pending"');
    expect(html).toContain("data-tikz-source=");
    expect(html).toContain("TikZをSVG化しています");
  });

  it("does not let an aborted preview poison the next identical render", async () => {
    let resolveResponse:
      | ((value: { ok: boolean; json: () => Promise<{ svg: string }> }) => void)
      | undefined;
    const response = new Promise<{
      ok: boolean;
      json: () => Promise<{ svg: string }>;
    }>((resolve) => {
      resolveResponse = resolve;
    });
    const fetchMock = vi.fn(() => response);
    vi.stubGlobal("fetch", fetchMock);

    const source = "\\begin{tikzpicture}\\draw (0,0)--(1,0);\\end{tikzpicture}";
    const firstTarget = document.createElement("div");
    firstTarget.innerHTML = `<div class="tikz-diagram tikz-diagram-pending" data-tikz-source="${encodeURIComponent(source)}"></div>`;
    document.body.append(firstTarget);
    const controller = new AbortController();
    const first = hydrateTikzDiagrams(firstTarget, {
      endpoint: "/tikz-test",
      signal: controller.signal,
    });
    await new Promise((resolve) => window.setTimeout(resolve, 0));
    controller.abort();

    const secondTarget = document.createElement("div");
    secondTarget.innerHTML = `<div class="tikz-diagram tikz-diagram-pending" data-tikz-source="${encodeURIComponent(source)}"></div>`;
    document.body.append(secondTarget);
    const second = hydrateTikzDiagrams(secondTarget, {
      endpoint: "/tikz-test",
    });
    resolveResponse?.({
      ok: true,
      json: async () => ({ svg: '<svg aria-label="ok"></svg>' }),
    });
    await Promise.all([first, second]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(secondTarget.querySelector("svg")).not.toBeNull();
    expect(firstTarget.querySelector("[data-tikz-source]")).not.toBeNull();
    vi.unstubAllGlobals();
  });
});
