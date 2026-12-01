import { kanaToJapaneseBraille } from "../lib/japanese-braille";
import {
  buildKanjiArticleMarkdown,
  buildVerticalArticleMarkdown,
  parseKanjiArticleSections,
  parseKanjiEntries,
} from "../lib/japanese-article-tools";

const rubyPattern = /｜([^｜《\n]+)《([^《》\n]+)》/gu;

function appendRubyLine(target: HTMLElement, source: string): void {
  let cursor = 0;
  for (const match of source.matchAll(rubyPattern)) {
    const start = match.index ?? 0;
    if (start > cursor) target.append(source.slice(cursor, start));
    const ruby = target.ownerDocument.createElement("ruby");
    ruby.append(target.ownerDocument.createTextNode(match[1]));
    const reading = target.ownerDocument.createElement("rt");
    reading.textContent = match[2];
    ruby.append(reading);
    target.append(ruby);
    cursor = start + match[0].length;
  }
  target.append(source.slice(cursor));
}

interface TextRange {
  start: number;
  end: number;
}

function blockInsertion(
  body: HTMLTextAreaElement,
  source: string,
  range?: TextRange | null,
): string {
  const start = range?.start ?? body.selectionStart ?? body.value.length;
  const end = range?.end ?? body.selectionEnd ?? start;
  const before = body.value.slice(0, start);
  const after = body.value.slice(end);
  const prefix =
    !before || before.endsWith("\n\n")
      ? ""
      : before.endsWith("\n")
        ? "\n"
        : "\n\n";
  const suffix =
    !after || after.startsWith("\n\n")
      ? ""
      : after.startsWith("\n")
        ? "\n"
        : "\n\n";
  return `${prefix}${source}${suffix}`;
}

export function initializeJapaneseArticleTools(
  root: HTMLElement,
  body: HTMLTextAreaElement,
  insertAtCursor: (value: string) => void,
): void {
  if (root.dataset.japaneseAuthoringInitialized === "true") return;
  const dialog = root.querySelector<HTMLDialogElement>(
    "[data-japanese-authoring-dialog]",
  );
  const openButton = root.querySelector<HTMLButtonElement>(
    "[data-open-japanese-authoring]",
  );
  const closeButton = root.querySelector<HTMLButtonElement>(
    "[data-close-japanese-authoring]",
  );
  const insertButton = root.querySelector<HTMLButtonElement>(
    "[data-insert-japanese-article]",
  );
  const status = root.querySelector<HTMLOutputElement>(
    "[data-japanese-authoring-status]",
  );
  const inlineStatus = root.querySelector<HTMLOutputElement>(
    "[data-japanese-authoring-inline-status]",
  );
  if (
    !dialog ||
    !openButton ||
    !closeButton ||
    !insertButton ||
    !status ||
    !inlineStatus
  )
    return;
  root.dataset.japaneseAuthoringInitialized = "true";

  const tabs = [
    ...root.querySelectorAll<HTMLButtonElement>("[data-japanese-tool-tab]"),
  ];
  const panels = [
    ...root.querySelectorAll<HTMLElement>("[data-japanese-tool-panel]"),
  ];
  const kanjiHeading = root.querySelector<HTMLInputElement>(
    "[data-kanji-section-heading]",
  )!;
  const kanjiSingle = root.querySelector<HTMLTextAreaElement>(
    "[data-kanji-single-entries]",
  )!;
  const kanjiCompound = root.querySelector<HTMLTextAreaElement>(
    "[data-kanji-compound-entries]",
  )!;
  const kanjiNotes =
    root.querySelector<HTMLTextAreaElement>("[data-kanji-notes]")!;
  const kanjiPreview = root.querySelector<HTMLElement>(
    "[data-kanji-source-preview]",
  )!;
  const kanjiWarning = root.querySelector<HTMLOutputElement>(
    "[data-kanji-warning]",
  )!;
  const scanKanjiSectionsButton = root.querySelector<HTMLButtonElement>(
    "[data-scan-kanji-sections]",
  )!;
  const kanjiSectionPicker = root.querySelector<HTMLElement>(
    "[data-kanji-section-picker]",
  )!;
  const existingKanjiSectionSelect = root.querySelector<HTMLSelectElement>(
    "[data-kanji-existing-section]",
  )!;
  const loadKanjiSectionButton = root.querySelector<HTMLButtonElement>(
    "[data-load-kanji-section]",
  )!;
  const newKanjiSectionButton = root.querySelector<HTMLButtonElement>(
    "[data-new-kanji-section]",
  )!;
  const kanjiLoadStatus = root.querySelector<HTMLOutputElement>(
    "[data-kanji-load-status]",
  )!;
  const verticalKind = root.querySelector<HTMLSelectElement>(
    "[data-vertical-kind]",
  )!;
  const verticalSource = root.querySelector<HTMLTextAreaElement>(
    "[data-vertical-source]",
  )!;
  const verticalPreview = root.querySelector<HTMLElement>(
    "[data-vertical-preview]",
  )!;
  const verticalWarning = root.querySelector<HTMLOutputElement>(
    "[data-vertical-warning]",
  )!;
  const verticalPreviewSize = root.querySelector<HTMLSelectElement>(
    "[data-vertical-preview-size]",
  )!;
  const kobunTools = root.querySelector<HTMLElement>("[data-kobun-tools]")!;
  const kanbunTools = root.querySelector<HTMLElement>("[data-kanbun-tools]")!;
  const brailleKanaSource = root.querySelector<HTMLTextAreaElement>(
    "[data-braille-kana-source]",
  )!;
  const brailleKanaPreview = root.querySelector<HTMLElement>(
    "[data-braille-kana-preview]",
  )!;
  const brailleKanaWarning = root.querySelector<HTMLOutputElement>(
    "[data-braille-kana-warning]",
  )!;
  const brailleDirectSource = root.querySelector<HTMLTextAreaElement>(
    "[data-braille-direct-source]",
  )!;
  const brailleDirectWarning = root.querySelector<HTMLOutputElement>(
    "[data-braille-direct-warning]",
  )!;
  let activeTab = "kanji";
  let brailleMode = "kana";
  const selectedDots = new Set<number>();
  let parsedKanjiSections: ReturnType<typeof parseKanjiArticleSections> = [];
  let replacementRange: TextRange | null = null;

  const updateInsertButtonLabel = () => {
    insertButton.textContent =
      activeTab === "kanji" && replacementRange
        ? "選択した見出しを置き換える"
        : "本文へ挿入";
  };

  const updateAvailability = () => {
    const editable = !body.disabled && !body.readOnly;
    openButton.disabled = !editable;
    if (!editable) {
      openButton.title = "編集できる原稿を開くと利用できます。";
      if (dialog.open) dialog.close();
    } else {
      openButton.removeAttribute("title");
    }
    updateInsertButton();
  };

  const currentSource = (): string => {
    if (activeTab === "kanji") {
      const parsedSingle = parseKanjiEntries(kanjiSingle.value);
      const parsedCompound = parseKanjiEntries(kanjiCompound.value);
      if (
        parsedSingle.invalidLines.length ||
        parsedCompound.invalidLines.length
      ) {
        throw new Error("漢字と読みを「漢字 | 読み」の形で入力してください。");
      }
      return buildKanjiArticleMarkdown({
        sectionHeading: kanjiHeading.value,
        singleEntries: kanjiSingle.value,
        compoundEntries: kanjiCompound.value,
        notes: kanjiNotes.value,
      });
    }
    if (activeTab === "vertical") {
      const kind = verticalKind.value === "kanbun" ? "kanbun" : "kobun";
      return buildVerticalArticleMarkdown(kind, verticalSource.value);
    }
    const result =
      brailleMode === "kana"
        ? kanaToJapaneseBraille(brailleKanaSource.value)
        : { braille: brailleDirectSource.value, unsupported: [] as string[] };
    if (!result.braille.trim())
      throw new Error("本文に挿入する点字がありません。");
    return result.braille;
  };

  function updateInsertButton(): void {
    if (!insertButton) return;
    updateInsertButtonLabel();
    try {
      currentSource();
      insertButton.disabled = body.disabled || body.readOnly;
    } catch {
      insertButton.disabled = true;
    }
  }

  const updateKanjiPreview = () => {
    const singles = parseKanjiEntries(kanjiSingle.value);
    const compounds = parseKanjiEntries(kanjiCompound.value);
    const invalid = [...singles.invalidLines, ...compounds.invalidLines];
    const allEntries = [...singles.entries, ...compounds.entries];
    const duplicateCount =
      allEntries.length -
      new Set(
        allEntries.map(
          ({ character, reading }) => `${character}\u0000${reading}`,
        ),
      ).size;
    const warnings: string[] = [];
    if (invalid.length)
      warnings.push(
        `読みを区切れていない行があります（${invalid.length}行）。例: 漢字 | よみ`,
      );
    if (duplicateCount)
      warnings.push(`同じ漢字と読みの行が${duplicateCount}件重複しています。`);
    kanjiWarning.textContent = warnings.join(" ");
    try {
      kanjiPreview.textContent = buildKanjiArticleMarkdown({
        sectionHeading: kanjiHeading.value,
        singleEntries: kanjiSingle.value,
        compoundEntries: kanjiCompound.value,
        notes: kanjiNotes.value,
      });
    } catch (error) {
      kanjiPreview.textContent = "";
      if (!invalid.length)
        kanjiWarning.textContent =
          error instanceof Error ? error.message : "項目を入力してください。";
    }
  };

  const updateVerticalPreview = () => {
    const source = verticalSource.value.replace(/\r\n?/gu, "\n");
    const isKanbun = verticalKind.value === "kanbun";
    kobunTools.hidden = isKanbun;
    kanbunTools.hidden = !isKanbun;
    verticalPreview.replaceChildren();
    if (!source.trim()) {
      verticalPreview.textContent = "本文を入力すると縦書きで表示します。";
      verticalPreview.classList.add("is-empty");
      verticalWarning.textContent = "";
      return;
    }
    verticalPreview.classList.remove("is-empty");
    for (const line of source.split("\n")) {
      const paragraph = root.ownerDocument.createElement("p");
      appendRubyLine(paragraph, line);
      verticalPreview.append(paragraph);
    }
    try {
      buildVerticalArticleMarkdown(isKanbun ? "kanbun" : "kobun", source);
      verticalWarning.textContent = "";
    } catch (error) {
      verticalWarning.textContent =
        error instanceof Error ? error.message : "本文を確認してください。";
    }
  };

  const loadSelectedKanjiSection = () => {
    const index = Number(existingKanjiSectionSelect.value);
    const section = parsedKanjiSections[index];
    if (!section || section.error) {
      kanjiLoadStatus.textContent =
        section?.error ?? "編集する見出しを選択してください。";
      return;
    }
    kanjiHeading.value = section.heading;
    kanjiSingle.value = section.singleEntries;
    kanjiCompound.value = section.compoundEntries;
    kanjiNotes.value = section.notes;
    replacementRange = { start: section.start, end: section.end };
    kanjiLoadStatus.textContent = `「${section.heading}」を読み込みました。保存前に生成プレビューを確認してください。`;
    updateAll();
  };

  scanKanjiSectionsButton.addEventListener("click", () => {
    parsedKanjiSections = parseKanjiArticleSections(body.value);
    const available = parsedKanjiSections
      .map((section, index) => ({ section, index }))
      .filter(({ section }) => !section.error);
    existingKanjiSectionSelect.replaceChildren(
      new Option("見出しを選択", ""),
      ...available.map(
        ({ section, index }) =>
          new Option(`## ${section.heading}`, String(index)),
      ),
    );
    kanjiSectionPicker.hidden = available.length === 0;
    loadKanjiSectionButton.hidden = available.length === 0;
    const unsupportedCount = parsedKanjiSections.length - available.length;
    if (!available.length) {
      kanjiLoadStatus.textContent = parsedKanjiSections.length
        ? "編集できる漢字表の見出しがありません。対応外の表は本文で直接編集してください。"
        : "本文に##見出しがありません。新しい見出しを作成できます。";
      return;
    }
    kanjiLoadStatus.textContent = `${available.length}件の見出しを読み込めます。${unsupportedCount ? ` 対応外の見出し${unsupportedCount}件は本文に残ります。` : ""}`;
  });
  loadKanjiSectionButton.addEventListener("click", loadSelectedKanjiSection);
  newKanjiSectionButton.addEventListener("click", () => {
    replacementRange = null;
    existingKanjiSectionSelect.value = "";
    kanjiHeading.value = "";
    kanjiSingle.value = "";
    kanjiCompound.value = "";
    kanjiNotes.value = "";
    kanjiLoadStatus.textContent =
      "新しい見出しを作成します。本文への挿入位置を選択してください。";
    updateAll();
  });

  const updateBrailleKana = () => {
    const result = kanaToJapaneseBraille(brailleKanaSource.value);
    brailleKanaPreview.textContent = result.braille;
    brailleKanaWarning.textContent = result.unsupported.length
      ? `点字に変換できない文字はそのまま表示しています: ${result.unsupported.join("、")}`
      : "";
  };

  const updateBrailleDirect = () => {
    const invalid = [...brailleDirectSource.value].filter((character) => {
      const code = character.codePointAt(0) ?? 0;
      return (
        code !== 0x0a &&
        code !== 0x0d &&
        code !== 0x2800 &&
        !(code >= 0x2800 && code <= 0x28ff) &&
        !/\s/u.test(character)
      );
    });
    brailleDirectWarning.textContent = invalid.length
      ? `点字以外の文字も含まれています: ${[...new Set(invalid)].join("、")}`
      : "";
  };

  const updateAll = () => {
    updateKanjiPreview();
    updateVerticalPreview();
    updateBrailleKana();
    updateBrailleDirect();
    updateInsertButton();
  };

  const selectTab = (name: string) => {
    activeTab = name;
    for (const tab of tabs)
      tab.setAttribute(
        "aria-selected",
        String(tab.dataset.japaneseToolTab === name),
      );
    for (const panel of panels)
      panel.hidden = panel.dataset.japaneseToolPanel !== name;
    status.textContent = "";
    updateInsertButton();
  };

  const setBrailleMode = (mode: string) => {
    brailleMode = mode === "direct" ? "direct" : "kana";
    root
      .querySelectorAll<HTMLButtonElement>("[data-braille-mode]")
      .forEach((button) => {
        button.setAttribute(
          "aria-pressed",
          String(button.dataset.brailleMode === brailleMode),
        );
      });
    root
      .querySelectorAll<HTMLElement>("[data-braille-panel]")
      .forEach((panel) => {
        panel.hidden = panel.dataset.braillePanel !== brailleMode;
      });
    updateInsertButton();
  };

  const insertBrailleCell = (mask: number) => {
    const start = brailleDirectSource.selectionStart;
    const end = brailleDirectSource.selectionEnd;
    brailleDirectSource.setRangeText(
      String.fromCodePoint(0x2800 + mask),
      start,
      end,
      "end",
    );
    brailleDirectSource.dispatchEvent(new Event("input", { bubbles: true }));
    brailleDirectSource.focus();
  };

  for (const button of tabs) {
    button.addEventListener("click", () =>
      selectTab(button.dataset.japaneseToolTab ?? "kanji"),
    );
  }
  for (const button of root.querySelectorAll<HTMLButtonElement>(
    "[data-braille-mode]",
  )) {
    button.addEventListener("click", () =>
      setBrailleMode(button.dataset.brailleMode ?? "kana"),
    );
  }
  for (const field of [
    kanjiHeading,
    kanjiSingle,
    kanjiCompound,
    kanjiNotes,
    verticalKind,
    verticalSource,
    brailleKanaSource,
    brailleDirectSource,
  ]) {
    field.addEventListener("input", updateAll);
    field.addEventListener("change", updateAll);
  }
  verticalPreviewSize.addEventListener("change", () => {
    verticalPreview.style.setProperty(
      "--japanese-vertical-font-size",
      verticalPreviewSize.value,
    );
  });
  for (const button of root.querySelectorAll<HTMLButtonElement>(
    "[data-vertical-mark]",
  )) {
    button.addEventListener("click", () => {
      const mark = button.dataset.verticalMark;
      if (!mark) return;
      const start = verticalSource.selectionStart;
      const end = verticalSource.selectionEnd;
      verticalSource.setRangeText(mark, start, end, "end");
      verticalSource.dispatchEvent(new Event("input", { bubbles: true }));
      verticalSource.focus();
    });
  }
  root
    .querySelector<HTMLButtonElement>("[data-insert-vertical-ruby]")
    ?.addEventListener("click", () => {
      const start = verticalSource.selectionStart;
      const end = verticalSource.selectionEnd;
      const selected = verticalSource.value.slice(start, end) || "語句";
      const insertion = `｜${selected}《よみ》`;
      verticalSource.setRangeText(insertion, start, end, "end");
      const readingStart = start + selected.length + 2;
      verticalSource.setSelectionRange(readingStart, readingStart + 2);
      verticalSource.dispatchEvent(new Event("input", { bubbles: true }));
      verticalSource.focus();
    });

  const setDotState = (button: HTMLButtonElement, selected: boolean) => {
    const dot = Number(button.dataset.brailleDot);
    if (!Number.isInteger(dot) || dot < 1 || dot > 6) return;
    button.setAttribute("aria-pressed", String(selected));
    if (selected) selectedDots.add(dot);
    else selectedDots.delete(dot);
  };
  root
    .querySelectorAll<HTMLButtonElement>("[data-braille-dot]")
    .forEach((button) => {
      button.addEventListener("click", () =>
        setDotState(button, button.getAttribute("aria-pressed") !== "true"),
      );
    });
  root
    .querySelector<HTMLButtonElement>("[data-append-braille-cell]")
    ?.addEventListener("click", () => {
      const mask = [...selectedDots].reduce(
        (value, dot) => value | (1 << (dot - 1)),
        0,
      );
      insertBrailleCell(mask);
      selectedDots.clear();
      root
        .querySelectorAll<HTMLButtonElement>("[data-braille-dot]")
        .forEach((button) => setDotState(button, false));
    });
  root
    .querySelector<HTMLButtonElement>("[data-append-braille-blank]")
    ?.addEventListener("click", () => insertBrailleCell(0));

  const keyToDot: Record<string, number> = {
    f: 1,
    d: 2,
    s: 3,
    j: 4,
    k: 5,
    l: 6,
  };
  const pressedDots = new Set<number>();
  let chordMask = 0;
  const flushChord = () => {
    if (chordMask) insertBrailleCell(chordMask);
    chordMask = 0;
    pressedDots.clear();
  };
  brailleDirectSource.addEventListener("keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const dot = keyToDot[event.key.toLowerCase()];
    if (!dot) return;
    event.preventDefault();
    pressedDots.add(dot);
    chordMask |= 1 << (dot - 1);
  });
  brailleDirectSource.addEventListener("keyup", (event) => {
    const dot = keyToDot[event.key.toLowerCase()];
    if (!dot || !chordMask) return;
    event.preventDefault();
    pressedDots.delete(dot);
    if (!pressedDots.size) flushChord();
  });
  brailleDirectSource.addEventListener("blur", flushChord);

  openButton.addEventListener("click", () => {
    if (body.disabled || body.readOnly) return;
    inlineStatus.textContent = "";
    status.textContent = "";
    dialog.showModal();
  });
  closeButton.addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
  insertButton.addEventListener("click", () => {
    try {
      const source = currentSource();
      const targetRange = activeTab === "kanji" ? replacementRange : null;
      const insertion = blockInsertion(body, source, targetRange);
      if (targetRange)
        body.setSelectionRange(targetRange.start, targetRange.end);
      dialog.close();
      insertAtCursor(insertion);
      if (targetRange) {
        replacementRange = null;
        kanjiLoadStatus.textContent =
          "読み込んだ見出しを本文で置き換えました。";
      }
      inlineStatus.textContent =
        "本文へ挿入しました。プレビューで確認できます。";
      updateInsertButtonLabel();
    } catch (error) {
      status.textContent =
        error instanceof Error ? error.message : "本文へ挿入できませんでした。";
    }
  });

  const observer = new MutationObserver(updateAvailability);
  observer.observe(body, {
    attributes: true,
    attributeFilter: ["disabled", "readonly"],
  });
  updateAll();
  updateAvailability();
}
