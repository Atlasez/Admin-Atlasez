export interface KanjiEntry {
  character: string;
  reading: string;
}

export interface KanjiEntryParseResult {
  entries: KanjiEntry[];
  invalidLines: string[];
}

export interface KanjiArticleMarkdownInput {
  sectionHeading: string;
  singleEntries: string;
  compoundEntries: string;
  notes?: string;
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
    if (parts.length < 2 || !parts[0] || !parts[1]) {
      invalidLines.push(trimmed);
      continue;
    }
    entries.push({ character: parts[0], reading: parts.slice(1).join(" | ") });
  }

  return { entries, invalidLines };
}

function tableCell(value: string): string {
  return normalizeLine(value).replace(/\\/gu, "\\\\").replace(/\|/gu, "\\|");
}

function entryTable(entries: KanjiEntry[]): string[] {
  return [
    "| 漢字 | 読み |",
    "| --- | --- |",
    ...entries.map(
      ({ character, reading }) =>
        `| ${tableCell(character)} | ${tableCell(reading)} |`,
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
  const singles = parseKanjiEntries(input.singleEntries).entries;
  const compounds = parseKanjiEntries(input.compoundEntries).entries;
  const notes = input.notes?.replace(/\r\n?/gu, "\n").trim() ?? "";

  if (!sectionHeading) throw new Error("項目見出しを入力してください。");
  if (!singles.length && !compounds.length && !notes) {
    throw new Error("一字・熟語・説明のいずれかを入力してください。");
  }

  const lines = [`## ${sectionHeading}`];
  if (singles.length) {
    lines.push("", "### 【一字】", "", ...entryTable(singles));
  }
  if (compounds.length) {
    lines.push("", "### 【熟語】", "", ...entryTable(compounds));
  }
  if (notes) lines.push("", notes);
  return lines.join("\n");
}

export type JapaneseVerticalKind = "kobun" | "kanbun";

export function buildVerticalArticleMarkdown(
  kind: JapaneseVerticalKind,
  source: string,
): string {
  const body = source.replace(/\r\n?/gu, "\n").trim();
  if (!body) throw new Error("縦書きにする本文を入力してください。");

  const fence = [":::" as const, "::::" as const].find(
    (candidate) => !body.split("\n").some((line) => line.trim() === candidate),
  );
  if (!fence) {
    throw new Error(
      "本文に ::: と :::: だけの行があります。本文を編集してから挿入してください。",
    );
  }

  const title = kind === "kanbun" ? "漢文" : "古文";
  return `${fence}vertical[${title}]\n\n${body}\n\n${fence}`;
}
