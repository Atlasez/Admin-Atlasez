export interface KanjiEntry {
  character: string;
  /** Readings are separated by ` | ` when an article has multiple reading columns. */
  reading: string;
}

export interface KanjiEntryParseResult {
  entries: KanjiEntry[];
  invalidLines: string[];
}

export type KanjiArticleFormat = "canonical" | "legacy";
export type KanjiArticleCategoryStyle = "bracket" | "ornate";

export interface KanjiArticleMarkdownInput {
  sectionHeading: string;
  singleEntries: string;
  compoundEntries: string;
  notes?: string;
  format?: KanjiArticleFormat;
  categoryStyle?: KanjiArticleCategoryStyle;
  separatorAfter?: boolean;
}

export interface KanjiArticleSection {
  heading: string;
  singleEntries: string;
  compoundEntries: string;
  notes: string;
  format: KanjiArticleFormat;
  categoryStyle?: KanjiArticleCategoryStyle;
  separatorAfter: boolean;
  start: number;
  end: number;
  error?: string;
}

const normalizeLine = (value: string): string =>
  value
    .replace(/\r\n?/gu, "\n")
    .replace(/[\t\u3000 ]+/gu, " ")
    .trim();

export function parseKanjiEntries(source: string): KanjiEntryParseResult {
  const entries: KanjiEntry[] = [];
  const invalidLines: string[] = [];

  for (const line of source.replace(/\r\n?/gu, "\n").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const parts = trimmed.split(/\s*\|\s*|\t/u).map((part) => part.trim());
    if (!parts[0]) {
      invalidLines.push(trimmed);
      continue;
    }
    entries.push({ character: parts[0], reading: parts.slice(1).join(" | ") });
  }

  return { entries, invalidLines };
}

function splitMarkdownTableRow(line: string): string[] | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith("|") || !trimmed.endsWith("|")) return null;

  const cells: string[] = [];
  let cell = "";
  const content = trimmed.slice(1, -1);
  for (let index = 0; index < content.length; index += 1) {
    const character = content[index];
    if (character === "\\" && index + 1 < content.length) {
      cell += character + content[index + 1];
      index += 1;
      continue;
    }
    if (character === "|") {
      cells.push(cell.trim());
      cell = "";
      continue;
    }
    cell += character;
  }
  cells.push(cell.trim());
  return cells.map((value) => value.replace(/\\([\\|])/gu, "$1"));
}

const categoryHeading = (line: string, level: 3 | 4) => {
  const marker = "#".repeat(level);
  const match = new RegExp(
    `^${marker}\\s+([【〖])(一字|熟語)([】〗])\\s*$`,
    "u",
  ).exec(line.trim());
  if (!match) return null;
  return {
    kind: match[2] === "一字" ? "single" : "compound",
    categoryStyle:
      match[1] === "〖" && match[3] === "〗" ? "ornate" : "bracket",
  } as const;
};

function failedSection(
  heading: string,
  format: KanjiArticleFormat,
  separatorAfter: boolean,
  start: number,
  end: number,
  error: string,
): KanjiArticleSection {
  return {
    heading,
    singleEntries: "",
    compoundEntries: "",
    notes: "",
    format,
    separatorAfter,
    start,
    end,
    error,
  };
}

function parseKanjiArticleSection(
  heading: string,
  format: KanjiArticleFormat,
  start: number,
  end: number,
  content: string,
): KanjiArticleSection {
  const singleEntries: string[] = [];
  const compoundEntries: string[] = [];
  const notes: string[] = [];
  let currentKind: "single" | "compound" | null = null;
  let categoryStyle: KanjiArticleCategoryStyle = "bracket";
  let separatorAfter = false;
  const subsectionLevel = format === "legacy" ? 4 : 3;

  for (const line of content.replace(/\r\n?/gu, "\n").split("\n")) {
    const trimmed = line.trim();
    if (/^---+$/u.test(trimmed)) {
      separatorAfter = true;
      continue;
    }

    const subsection = categoryHeading(line, subsectionLevel);
    if (subsection) {
      currentKind = subsection.kind;
      categoryStyle = subsection.categoryStyle;
      continue;
    }

    if (/^#{1,6}\s/u.test(trimmed) || /^:{3,}/u.test(trimmed)) {
      return failedSection(
        heading,
        format,
        separatorAfter,
        start,
        end,
        "対応していない見出しまたはブロック記法が含まれています。",
      );
    }
    if (!trimmed) {
      if (currentKind === "compound") compoundEntries.push("");
      continue;
    }

    const cells = splitMarkdownTableRow(line);
    if (cells) {
      if (
        cells.length >= 2 &&
        cells[0] === "漢字" &&
        (cells[1] === "読み" || cells[1] === "音読み")
      ) {
        continue;
      }
      if (cells.every((cell) => /^:?-{3,}:?$/u.test(cell))) continue;
      if (currentKind === "single") {
        if ((format !== "legacy" && cells.length < 2) || !cells[0]) {
          return failedSection(
            heading,
            format,
            separatorAfter,
            start,
            end,
            "漢字表の行を読み取れません。本文で確認してください。",
          );
        }
        singleEntries.push(
          cells.length > 1
            ? `${cells[0]} | ${cells.slice(1).join(" | ")}`
            : cells[0],
        );
      } else if (currentKind === "compound") {
        compoundEntries.push(line);
      } else {
        notes.push(line);
      }
      continue;
    }

    if (currentKind === "compound") compoundEntries.push(line);
    else notes.push(line);
  }

  const singles = singleEntries.join("\n").trim();
  const compounds = compoundEntries.join("\n").trim();
  const noteText = notes.join("\n").trim();
  if (!singles && !compounds && !noteText) {
    return failedSection(
      heading,
      format,
      separatorAfter,
      start,
      end,
      "編集できる一字・熟語の表や説明がありません。",
    );
  }

  return {
    heading,
    singleEntries: singles,
    compoundEntries: compounds,
    notes: noteText,
    format,
    categoryStyle,
    separatorAfter,
    start,
    end,
  };
}

/** Read both current `## item` sections and the public site's legacy `### item` blocks. */
export function parseKanjiArticleSections(
  source: string,
): KanjiArticleSection[] {
  const normalized = source.replace(/\r\n?/gu, "\n");
  const roots = [...normalized.matchAll(/^##[ \t]+(?!#)(.+?)[ \t]*$/gmu)];
  const result: KanjiArticleSection[] = [];

  roots.forEach((root, rootIndex) => {
    const rootStart = root.index ?? 0;
    const rootEnd = roots[rootIndex + 1]?.index ?? normalized.length;
    const rootContentStart = rootStart + root[0].length;
    const rootContent = normalized.slice(rootContentStart, rootEnd);
    const childHeadings = [
      ...rootContent.matchAll(/^###[ \t]+(.+?)[ \t]*$/gmu),
    ];
    const legacyItems = childHeadings.filter((child, childIndex) => {
      const childContentStart =
        rootContentStart + (child.index ?? 0) + child[0].length;
      const childEnd =
        rootContentStart +
        (childHeadings[childIndex + 1]?.index ?? rootContent.length);
      return /^####[ \t]+[【〖](?:一字|熟語)[】〗]/mu.test(
        normalized.slice(childContentStart, childEnd),
      );
    });

    if (legacyItems.length) {
      legacyItems.forEach((child, index) => {
        const relativeStart = child.index ?? 0;
        const start = rootContentStart + relativeStart;
        const relativeEnd =
          childHeadings[childHeadings.indexOf(child) + 1]?.index ??
          rootContent.length;
        const candidateEnd = rootContentStart + relativeEnd;
        const heading = child[1].trim();
        const headingEnd = start + child[0].length;
        const nextLegacyStart = legacyItems[index + 1]
          ? rootContentStart + (legacyItems[index + 1].index ?? 0)
          : rootEnd;
        const blockEnd = Math.min(candidateEnd, nextLegacyStart);
        let end = blockEnd;
        let contentEnd = blockEnd;
        if (index === legacyItems.length - 1) {
          const tail = normalized.slice(headingEnd, blockEnd);
          const footerSeparator = /^---+[ \t]*$/mu.exec(tail);
          if (footerSeparator?.index !== undefined) {
            contentEnd = headingEnd + footerSeparator.index;
            end = contentEnd;
          }
        }
        result.push(
          parseKanjiArticleSection(
            heading,
            "legacy",
            start,
            end,
            normalized.slice(headingEnd, contentEnd),
          ),
        );
      });
      return;
    }

    const heading = root[1].trim();
    result.push(
      parseKanjiArticleSection(
        heading,
        "canonical",
        rootStart,
        rootEnd,
        rootContent,
      ),
    );
  });

  return result;
}

function tableCell(value: string): string {
  return normalizeLine(value).replace(/\\/gu, "\\\\").replace(/\|/gu, "\\|");
}

function entryTable(
  entries: KanjiEntry[],
  format: KanjiArticleFormat,
): string[] {
  if (format === "legacy") {
    const readingColumns = Math.max(
      2,
      ...entries.map(({ reading }) => reading.split(" | ").length),
    );
    const separator = Array.from({ length: readingColumns + 1 }, () => "---");
    return [
      `| ${separator.join(" | ")} |`,
      ...entries.map(({ character, reading }) => {
        const readings = reading.split(" | ");
        while (readings.length < readingColumns) readings.push("");
        return `| ${[character, ...readings].map(tableCell).join(" | ")} |`;
      }),
    ];
  }

  return [
    "| 漢字 | 読み |",
    "| --- | --- |",
    ...entries.map(
      ({ character, reading }) =>
        `| ${tableCell(character)} | ${tableCell(reading.split(" | ").filter(Boolean).join("、"))} |`,
    ),
  ];
}

function headingText(value: string): string {
  return normalizeLine(value).replace(/^#+\s*/u, "");
}

export function buildKanjiArticleMarkdown(
  input: KanjiArticleMarkdownInput,
): string {
  const sectionHeading = headingText(input.sectionHeading);
  const parsedSingles = parseKanjiEntries(input.singleEntries);
  const singles = parsedSingles.entries;
  const compounds = input.compoundEntries.replace(/\r\n?/gu, "\n").trim();
  const notes = input.notes?.replace(/\r\n?/gu, "\n").trim() ?? "";
  const format = input.format ?? "canonical";
  const categoryStyle = input.categoryStyle ?? "bracket";
  const headingLevel = format === "legacy" ? "###" : "##";
  const subsectionLevel = format === "legacy" ? "####" : "###";
  const categoryHeadingText = (name: "一字" | "熟語") =>
    `${subsectionLevel} ${categoryStyle === "ornate" ? `〖${name}〗` : `【${name}】`}`;

  if (!sectionHeading) throw new Error("項目見出しを入力してください。");
  if (parsedSingles.invalidLines.length) {
    throw new Error(
      "漢字は「漢字 | 読み」または「漢字」の形で入力してください。",
    );
  }
  if (!singles.length && !compounds && !notes) {
    throw new Error("一字・熟語・説明のいずれかを入力してください。");
  }

  const lines = [`${headingLevel} ${sectionHeading}`];
  if (singles.length) {
    lines.push(
      "",
      categoryHeadingText("一字"),
      "",
      ...entryTable(singles, format),
    );
  }
  if (notes) lines.push("", notes);
  if (compounds) {
    lines.push("", categoryHeadingText("熟語"), "", compounds);
  }
  if (format === "legacy" && input.separatorAfter) lines.push("", "---");
  return lines.join("\n");
}

export type JapaneseVerticalKind = "kobun" | "kanbun";

export type JapaneseVerticalArticleSectionKey =
  | "translation"
  | "wordBreakdown"
  | "gloss"
  | "grammar"
  | "analysis"
  | "kundoku";

export type JapaneseVerticalArticleSections = Partial<
  Record<JapaneseVerticalArticleSectionKey, string>
>;

const verticalArticleSectionHeadings: Record<
  JapaneseVerticalKind,
  [JapaneseVerticalArticleSectionKey, string][]
> = {
  kobun: [
    ["translation", "訳例"],
    ["wordBreakdown", "品詞分解"],
    ["gloss", "語釈"],
    ["grammar", "文法"],
    ["analysis", "読解"],
  ],
  kanbun: [
    ["kundoku", "書き下し文"],
    ["translation", "現代語訳"],
    ["gloss", "語句"],
    ["grammar", "句法"],
    ["analysis", "読解"],
  ],
};

/** Insert standard Markdown supported by the current learning site's renderer. */
export function buildVerticalArticleMarkdown(
  kind: JapaneseVerticalKind,
  source: string,
  sections: JapaneseVerticalArticleSections = {},
): string {
  const body = source.replace(/\r\n?/gu, "\n").trim();
  if (!body)
    throw new Error(
      kind === "kanbun"
        ? "原文を入力してください。"
        : "本文を入力してください。",
    );

  const sourceHeading = kind === "kanbun" ? "原文" : "本文";
  const blocks = [`### ${sourceHeading}\n\n${body}`];
  for (const [key, heading] of verticalArticleSectionHeadings[kind]) {
    const content = sections[key]?.replace(/\r\n?/gu, "\n").trim();
    if (content) blocks.push(`### ${heading}\n\n${content}`);
  }
  return blocks.join("\n\n");
}
