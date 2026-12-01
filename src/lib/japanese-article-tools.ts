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

export interface KanjiArticleSection {
  heading: string;
  singleEntries: string;
  compoundEntries: string;
  notes: string;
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
    if (parts.length < 2 || !parts[0] || !parts[1]) {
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

function parseKanjiArticleSection(
  heading: string,
  start: number,
  end: number,
  content: string,
): KanjiArticleSection {
  const singles: string[] = [];
  const compounds: string[] = [];
  const notes: string[] = [];
  let currentKind: "single" | "compound" | null = null;
  let tableHeaderSeen = false;
  let noteStarted = false;

  for (const line of content.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    const subsection = /^###\s+【(一字|熟語)】\s*$/u.exec(trimmed);
    if (subsection) {
      if (noteStarted) {
        return {
          heading,
          singleEntries: "",
          compoundEntries: "",
          notes: "",
          start,
          end,
          error: "表の間に説明があるため、この形式では安全に再編集できません。",
        };
      }
      currentKind = subsection[1] === "一字" ? "single" : "compound";
      tableHeaderSeen = false;
      continue;
    }

    if (trimmed.startsWith("|")) {
      const cells = splitMarkdownTableRow(trimmed);
      if (!cells || cells.length !== 2) {
        return {
          heading,
          singleEntries: "",
          compoundEntries: "",
          notes: "",
          start,
          end,
          error: "2列の「漢字｜読み」表以外が含まれています。",
        };
      }
      if (cells[0] === "漢字" && cells[1] === "読み") {
        tableHeaderSeen = true;
        continue;
      }
      if (cells.every((cell) => /^:?-{3,}:?$/u.test(cell))) continue;
      if (!currentKind || !tableHeaderSeen) {
        return {
          heading,
          singleEntries: "",
          compoundEntries: "",
          notes: "",
          start,
          end,
          error: "表の見出しを確認できません。",
        };
      }
      const entry = `${cells[0]} | ${cells[1]}`;
      (currentKind === "single" ? singles : compounds).push(entry);
      continue;
    }

    if (/^#{1,6}\s/u.test(trimmed) || /^:{3,}/u.test(trimmed)) {
      return {
        heading,
        singleEntries: "",
        compoundEntries: "",
        notes: "",
        start,
        end,
        error: "対応していない見出しまたはブロック記法が含まれています。",
      };
    }
    noteStarted = true;
    notes.push(line);
  }

  if (!singles.length && !compounds.length && !notes.join("\n").trim()) {
    return {
      heading,
      singleEntries: "",
      compoundEntries: "",
      notes: "",
      start,
      end,
      error: "編集できる一字・熟語の表や説明がありません。",
    };
  }

  return {
    heading,
    singleEntries: singles.join("\n"),
    compoundEntries: compounds.join("\n"),
    notes: notes.join("\n").trim(),
    start,
    end,
  };
}

/** Parse Atlas-style `##` sections so one existing Kanji block can be replaced safely. */
export function parseKanjiArticleSections(
  source: string,
): KanjiArticleSection[] {
  const normalized = source.replace(/\r\n?/gu, "\n");
  const headings = [...normalized.matchAll(/^##[ \t]+(?!#)(.+?)[ \t]*$/gmu)];

  return headings.map((match, index) => {
    const start = match.index ?? 0;
    const end = headings[index + 1]?.index ?? normalized.length;
    const contentStart = start + match[0].length;
    const heading = match[1].trim();
    return parseKanjiArticleSection(
      heading,
      start,
      end,
      normalized.slice(contentStart, end),
    );
  });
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
