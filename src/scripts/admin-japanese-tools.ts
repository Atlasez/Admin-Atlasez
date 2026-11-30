import { kanaToJapaneseBraille } from "../lib/japanese-braille";

function initializeAdminWritingTools(): void {
  const pageRoot = document.querySelector<HTMLElement>("[data-writing-tools]");
  if (!pageRoot || pageRoot.dataset.writingToolsInitialized === "true") return;
  pageRoot.dataset.writingToolsInitialized = "true";

  const root = pageRoot;
  const storageKey = "atlasez-admin-writing-tools-v1";
  const draftFields = [
    ...root.querySelectorAll<
      HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
    >("[data-draft-key]"),
  ];
  let savedDraft: Record<string, string> = {};
  let storageAvailable = true;
  let saveTimer = 0;

  const getField = (key: string) =>
    root.querySelector<
      HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
    >(`[data-draft-key="${key}"]`);

  const getValue = (key: string) => getField(key)?.value ?? "";

  const setPanelStatus = (panelName: string, message: string) => {
    const status = root.querySelector<HTMLOutputElement>(
      `[data-save-status="${panelName}"]`,
    );
    if (status) status.textContent = message;
  };

  try {
    const stored = localStorage.getItem(storageKey);
    if (stored) {
      const parsed: unknown = JSON.parse(stored);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        savedDraft = Object.fromEntries(
          Object.entries(parsed).filter(
            (entry): entry is [string, string] => typeof entry[1] === "string",
          ),
        );
      }
    }
  } catch {
    storageAvailable = false;
  }

  for (const field of draftFields) {
    const key = field.dataset.draftKey;
    if (!key || !(key in savedDraft)) continue;
    if (field instanceof HTMLInputElement && field.type === "checkbox") {
      field.checked = savedDraft[key] === "true";
    } else {
      field.value = savedDraft[key];
    }
  }

  function saveDraft(): void {
    savedDraft = Object.fromEntries(
      draftFields.flatMap((field) => {
        const key = field.dataset.draftKey;
        if (!key) return [];
        const value =
          field instanceof HTMLInputElement && field.type === "checkbox"
            ? String(field.checked)
            : field.value;
        return [[key, value]];
      }),
    );

    try {
      localStorage.setItem(storageKey, JSON.stringify(savedDraft));
      storageAvailable = true;
    } catch {
      storageAvailable = false;
    }

    for (const panel of root.querySelectorAll<HTMLElement>(
      "[data-tool-panel]",
    )) {
      const name = panel.dataset.toolPanel;
      if (!name) continue;
      setPanelStatus(
        name,
        storageAvailable
          ? "この端末に下書きを保存しました"
          : "ブラウザーの保存領域を使えません。入力内容をファイルに保存してください",
      );
    }
  }

  function queueSave(): void {
    window.clearTimeout(saveTimer);
    saveTimer = window.setTimeout(saveDraft, 250);
  }

  function valueOf(selector: string): string {
    return (
      root.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)
        ?.value ?? ""
    );
  }

  function updateKanjiPreview(): void {
    const values: Record<string, string> = {
      character: getValue("kanji-character").trim() || "漢字",
      category: getValue("kanji-category").trim(),
      on: getValue("kanji-on").trim() || "—",
      kun: getValue("kanji-kun").trim() || "—",
      meaning:
        getValue("kanji-meaning").trim() ||
        "入力した内容がここに表示されます。",
      words: getValue("kanji-words"),
      example: getValue("kanji-example"),
    };

    for (const [key, value] of Object.entries(values)) {
      const target = root.querySelector<HTMLElement>(
        `[data-kanji-preview="${key}"]`,
      );
      if (target) target.textContent = value;
    }
  }

  function appendRubyText(target: HTMLElement, text: string): void {
    const pattern = /｜([^《\n]+)《([^》\n]+)》/gu;
    let lastIndex = 0;
    for (const match of text.matchAll(pattern)) {
      const index = match.index ?? 0;
      target.append(document.createTextNode(text.slice(lastIndex, index)));
      const ruby = document.createElement("ruby");
      ruby.append(document.createTextNode(match[1]));
      const reading = document.createElement("rt");
      reading.textContent = match[2];
      ruby.append(reading);
      target.append(ruby);
      lastIndex = index + match[0].length;
    }
    target.append(document.createTextNode(text.slice(lastIndex)));
  }

  function updateVerticalPreview(): void {
    const title = getValue("vertical-title").trim();
    const body = valueOf("[data-vertical-source]").replace(/\r\n?/g, "\n");
    const titleTarget = root.querySelector<HTMLElement>(
      "[data-vertical-preview-title]",
    );
    const bodyTarget = root.querySelector<HTMLElement>(
      "[data-vertical-preview-body]",
    );
    const kind = getField("vertical-kind") as HTMLSelectElement | null;
    const kobunTools = root.querySelector<HTMLElement>("[data-kobun-tools]");
    const kanbunTools = root.querySelector<HTMLElement>("[data-kanbun-tools]");

    if (titleTarget) {
      titleTarget.textContent = title;
      titleTarget.hidden = title.length === 0;
    }
    if (bodyTarget) {
      bodyTarget.replaceChildren();
      if (body.length === 0) {
        const placeholder = document.createElement("p");
        placeholder.className = "vertical-placeholder";
        placeholder.textContent =
          "本文を入力すると、ここに縦書きで表示されます。";
        bodyTarget.append(placeholder);
      } else {
        for (const line of body.split("\n")) {
          const paragraph = document.createElement("p");
          appendRubyText(paragraph, line);
          bodyTarget.append(paragraph);
        }
      }
    }

    const isKanbun = kind?.value === "kanbun";
    if (kobunTools) kobunTools.hidden = isKanbun;
    if (kanbunTools) kanbunTools.hidden = !isKanbun;
  }

  const brailleModeField = getField("braille-mode") as HTMLInputElement | null;
  const kanaSource = root.querySelector<HTMLTextAreaElement>(
    "[data-braille-kana-source]",
  );
  const kanaOutput = root.querySelector<HTMLTextAreaElement>(
    "[data-braille-kana-output]",
  );
  const rawSource = root.querySelector<HTMLTextAreaElement>(
    "[data-braille-raw-source]",
  );
  const perkinsInput = getField("braille-perkins") as HTMLInputElement | null;

  function brailleCell(mask: number, index: number): HTMLElement {
    const cell = document.createElement("span");
    cell.className = "braille-cell";
    const dotCount = mask & 0xc0 ? 8 : 6;
    cell.setAttribute("role", "img");
    const activeDots = Array.from(
      { length: dotCount },
      (_, dotIndex) => dotIndex + 1,
    ).filter((dot) => (mask & (1 << (dot - 1))) !== 0);
    cell.setAttribute(
      "aria-label",
      `点字${index + 1}マス目、${activeDots.length ? activeDots.map((dot) => `${dot}点`).join("・") : "空マス"}`,
    );

    const symbol = document.createElement("span");
    symbol.className = "braille-symbol";
    symbol.setAttribute("aria-hidden", "true");
    symbol.textContent = String.fromCodePoint(0x2800 + mask);
    cell.append(symbol);

    const grid = document.createElement("span");
    grid.className = "braille-dot-grid";
    grid.dataset.dotCount = String(dotCount);
    grid.setAttribute("aria-hidden", "true");
    const visualDots =
      dotCount === 8 ? [1, 2, 3, 7, 4, 5, 6, 8] : [1, 2, 3, 4, 5, 6];
    for (const dot of visualDots) {
      const dotElement = document.createElement("span");
      dotElement.className = "braille-dot";
      dotElement.textContent = String(dot);
      if (mask & (1 << (dot - 1))) dotElement.classList.add("is-raised");
      grid.append(dotElement);
    }
    cell.append(grid);
    return cell;
  }

  function drawBraille(value: string, target: HTMLElement): number {
    target.replaceChildren();
    let cellIndex = 0;
    const lines = value.split("\n");
    for (const line of lines) {
      const row = document.createElement("div");
      row.className = "braille-line";
      for (const character of [...line]) {
        const code = character.codePointAt(0) ?? 0;
        if (code >= 0x2800 && code <= 0x28ff) {
          row.append(brailleCell(code - 0x2800, cellIndex));
          cellIndex += 1;
        } else if (character === " " || character === "\t") {
          const gap = document.createElement("span");
          gap.className = "braille-noncell";
          gap.textContent = character === "\t" ? "⇥" : "　";
          gap.setAttribute("aria-label", "空白");
          row.append(gap);
        } else if (character) {
          const noncell = document.createElement("span");
          noncell.className = "braille-noncell";
          noncell.textContent = character;
          row.append(noncell);
        }
      }
      target.append(row);
    }
    return cellIndex;
  }

  function updateBrailleMode(): void {
    const mode = brailleModeField?.value === "raw" ? "raw" : "kana";
    for (const button of root.querySelectorAll<HTMLButtonElement>(
      "[data-braille-mode]",
    )) {
      const active = button.dataset.brailleMode === mode;
      button.setAttribute("aria-pressed", String(active));
    }
    for (const panel of root.querySelectorAll<HTMLElement>(
      "[data-braille-panel]",
    )) {
      panel.hidden = panel.dataset.braillePanel !== mode;
    }
  }

  function updateBraille(): void {
    if (kanaSource && kanaOutput) {
      const conversion = kanaToJapaneseBraille(kanaSource.value);
      kanaOutput.value = conversion.braille;
      const preview = root.querySelector<HTMLElement>(
        "[data-braille-kana-preview]",
      );
      const count = root.querySelector<HTMLOutputElement>(
        "[data-braille-kana-count]",
      );
      const warning = root.querySelector<HTMLOutputElement>(
        "[data-braille-kana-warning]",
      );
      if (preview && count) {
        const total = drawBraille(conversion.braille, preview);
        count.textContent = `${total}マス`;
      }
      if (warning) {
        warning.textContent = conversion.unsupported.length
          ? `変換できない文字はそのまま残しました：${conversion.unsupported.join("・")}。漢字は読みをかなで入力してください。`
          : "";
      }
    }

    if (rawSource) {
      const preview = root.querySelector<HTMLElement>(
        "[data-braille-raw-preview]",
      );
      const count = root.querySelector<HTMLOutputElement>(
        "[data-braille-raw-count]",
      );
      const warning = root.querySelector<HTMLOutputElement>(
        "[data-braille-raw-warning]",
      );
      const raw = rawSource.value;
      const cells = [...raw].filter((character) => {
        const code = character.codePointAt(0) ?? 0;
        return code >= 0x2800 && code <= 0x28ff;
      });
      if (preview && count) {
        const total = drawBraille(raw, preview);
        count.textContent = `${total}マス`;
      }
      if (warning) {
        const unsupported = [
          ...new Set(
            [...raw].filter((character) => {
              const code = character.codePointAt(0) ?? 0;
              return (
                !(code >= 0x2800 && code <= 0x28ff) &&
                character !== " " &&
                character !== "\t" &&
                character !== "\n"
              );
            }),
          ),
        ];
        const usesEightDots = cells.some((character) => {
          const mask = (character.codePointAt(0) ?? 0) - 0x2800;
          return (mask & 0xc0) !== 0;
        });
        warning.textContent = [
          unsupported.length
            ? `点字以外の文字が含まれています：${unsupported.join("・")}`
            : "",
          usesEightDots
            ? "7・8点を含むマスがあります。6点式では読めない場合があります。"
            : "",
        ]
          .filter(Boolean)
          .join(" ");
      }
    }
  }

  function updateAll(): void {
    updateKanjiPreview();
    updateVerticalPreview();
    updateBrailleMode();
    updateBraille();
  }

  function createKanjiMarkdown(): string {
    const character = getValue("kanji-character").trim() || "漢字";
    const category = getValue("kanji-category").trim();
    const on = getValue("kanji-on").trim();
    const kun = getValue("kanji-kun").trim();
    const meaning = getValue("kanji-meaning").trim();
    const words = getValue("kanji-words").trim();
    const example = getValue("kanji-example").trim();
    return [
      `# ${character}`,
      category ? `\n分類：${category}` : "",
      "\n## 読み",
      `- 音読み：${on || "未入力"}`,
      `- 訓読み：${kun || "未入力"}`,
      "\n## 意味・成り立ち",
      meaning || "（未入力）",
      "\n## 熟語・用例",
      words || "（未入力）",
      "\n## 例文・メモ",
      example || "（未入力）",
    ].join("\n");
  }

  function createVerticalText(): string {
    const title = getValue("vertical-title").trim();
    const body = valueOf("[data-vertical-source]").replace(/\r\n?/g, "\n");
    return [title ? `${title}\n` : "", body].join("");
  }

  function safeFileName(value: string, fallback: string): string {
    const cleaned = value
      .normalize("NFKC")
      .replace(/[\\/:*?"<>|\u0000-\u001f]/gu, "-")
      .trim()
      .replace(/\s+/gu, "-")
      .slice(0, 48);
    return cleaned || fallback;
  }

  async function copyText(
    text: string,
    status: HTMLOutputElement | null,
  ): Promise<void> {
    if (!text.trim()) {
      if (status) status.textContent = "コピーする内容がありません。";
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      if (status) status.textContent = "コピーしました。";
    } catch {
      if (status) {
        status.textContent =
          "コピーできませんでした。保存ボタンを使ってください。";
      }
    }
  }

  function downloadText(text: string, filename: string): void {
    const blob = new Blob([text], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.hidden = true;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function selectTool(name: string): void {
    for (const button of root.querySelectorAll<HTMLButtonElement>(
      "[data-tool-select]",
    )) {
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.toolSelect === name),
      );
    }
    for (const panel of root.querySelectorAll<HTMLElement>(
      "[data-tool-panel]",
    )) {
      panel.hidden = panel.dataset.toolPanel !== name;
    }
  }

  function insertAtSelection(
    textarea: HTMLTextAreaElement,
    insertion: string,
  ): void {
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    textarea.setRangeText(insertion, start, end, "end");
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
    textarea.focus();
  }

  function insertRuby(): void {
    const textarea = root.querySelector<HTMLTextAreaElement>(
      "[data-vertical-source]",
    );
    if (!textarea) return;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const selection = textarea.value.slice(start, end);
    const rubyText = selection || "語句";
    const insertion = `｜${rubyText}《よみ》`;
    textarea.setRangeText(insertion, start, end, "select");
    const readingStart = start + 1 + rubyText.length + 1;
    textarea.setSelectionRange(readingStart, readingStart + 2);
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
    textarea.focus();
  }

  const kanjiStatus = root.querySelector<HTMLOutputElement>(
    "[data-kanji-action-status]",
  );
  const verticalStatus = root.querySelector<HTMLOutputElement>(
    "[data-vertical-action-status]",
  );
  const brailleStatus = root.querySelector<HTMLOutputElement>(
    "[data-braille-action-status]",
  );

  root
    .querySelectorAll<HTMLButtonElement>("[data-tool-select]")
    .forEach((button) => {
      button.addEventListener("click", () =>
        selectTool(button.dataset.toolSelect ?? "kanji"),
      );
    });

  root
    .querySelectorAll<HTMLButtonElement>("[data-braille-mode]")
    .forEach((button) => {
      button.addEventListener("click", () => {
        if (brailleModeField)
          brailleModeField.value = button.dataset.brailleMode ?? "kana";
        updateBrailleMode();
        updateBraille();
        queueSave();
      });
    });

  root.addEventListener("input", (event) => {
    if (
      !(event.target instanceof Element) ||
      !event.target.closest("[data-writing-tools]")
    ) {
      return;
    }
    updateAll();
    queueSave();
  });
  root.addEventListener("change", (event) => {
    if (
      !(event.target instanceof Element) ||
      !event.target.closest("[data-writing-tools]")
    ) {
      return;
    }
    updateAll();
    queueSave();
  });

  root
    .querySelector<HTMLButtonElement>("[data-copy-kanji]")
    ?.addEventListener("click", () => {
      void copyText(createKanjiMarkdown(), kanjiStatus);
    });
  root
    .querySelector<HTMLButtonElement>("[data-download-kanji]")
    ?.addEventListener("click", () => {
      const name = safeFileName(getValue("kanji-character"), "kanji-note");
      downloadText(createKanjiMarkdown(), `${name}.md`);
      if (kanjiStatus) kanjiStatus.textContent = "Markdownを保存しました。";
    });
  root
    .querySelector<HTMLButtonElement>("[data-copy-vertical]")
    ?.addEventListener("click", () => {
      void copyText(createVerticalText(), verticalStatus);
    });
  root
    .querySelector<HTMLButtonElement>("[data-download-vertical]")
    ?.addEventListener("click", () => {
      const name = safeFileName(getValue("vertical-title"), "vertical-text");
      downloadText(createVerticalText(), `${name}.txt`);
      if (verticalStatus)
        verticalStatus.textContent = "テキストを保存しました。";
    });
  root
    .querySelector<HTMLButtonElement>("[data-copy-braille]")
    ?.addEventListener("click", () => {
      const text =
        brailleModeField?.value === "raw"
          ? (rawSource?.value ?? "")
          : (kanaOutput?.value ?? "");
      void copyText(text, brailleStatus);
    });
  root
    .querySelector<HTMLButtonElement>("[data-download-braille]")
    ?.addEventListener("click", () => {
      const text =
        brailleModeField?.value === "raw"
          ? (rawSource?.value ?? "")
          : (kanaOutput?.value ?? "");
      if (!text.trim()) {
        if (brailleStatus)
          brailleStatus.textContent = "保存する内容がありません。";
        return;
      }
      downloadText(text, "braille-draft.txt");
      if (brailleStatus) brailleStatus.textContent = "テキストを保存しました。";
    });

  root
    .querySelectorAll<HTMLButtonElement>("[data-reset-tool]")
    .forEach((button) => {
      button.addEventListener("click", () => {
        const name = button.dataset.resetTool;
        const panel = button.closest<HTMLElement>("[data-tool-panel]");
        if (!name || !panel) return;
        if (!window.confirm("この編集欄の下書きを空にしますか？")) return;
        for (const field of panel.querySelectorAll<
          HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
        >("[data-draft-key]")) {
          if (field instanceof HTMLInputElement && field.type === "checkbox") {
            field.checked = false;
          } else if (field instanceof HTMLSelectElement) {
            field.selectedIndex = 0;
          } else {
            field.value = "";
          }
        }
        if (name === "braille" && brailleModeField)
          brailleModeField.value = "kana";
        panel
          .querySelectorAll<HTMLOutputElement>(
            ".action-status, .warning-status",
          )
          .forEach((status) => {
            status.textContent = "";
          });
        updateAll();
        saveDraft();
      });
    });

  root
    .querySelectorAll<HTMLButtonElement>("[data-vertical-insert]")
    .forEach((button) => {
      button.addEventListener("click", () => {
        const insertion = button.dataset.verticalInsert;
        if (!insertion) return;
        if (insertion === "ruby") {
          insertRuby();
          return;
        }
        const textarea = root.querySelector<HTMLTextAreaElement>(
          "[data-vertical-source]",
        );
        if (!textarea) return;
        const start = textarea.selectionStart;
        const end = textarea.selectionEnd;
        const selection = textarea.value.slice(start, end);
        textarea.setRangeText(`${selection}${insertion}`, start, end, "end");
        textarea.dispatchEvent(new Event("input", { bubbles: true }));
        textarea.focus();
      });
    });

  const selectedDots = new Set<number>();
  function setDotState(button: HTMLButtonElement, pressed: boolean): void {
    const dot = Number(button.dataset.dotToggle);
    if (!Number.isInteger(dot) || dot < 1 || dot > 6) return;
    button.setAttribute("aria-pressed", String(pressed));
    if (pressed) selectedDots.add(dot);
    else selectedDots.delete(dot);
  }
  function brailleMaskFromDots(dotNumbers: Iterable<number>): number {
    let mask = 0;
    for (const dot of dotNumbers) mask |= 1 << (dot - 1);
    return mask;
  }
  function insertBrailleMask(mask: number): void {
    if (!rawSource) return;
    insertAtSelection(rawSource, String.fromCodePoint(0x2800 + mask));
  }

  root
    .querySelectorAll<HTMLButtonElement>("[data-dot-toggle]")
    .forEach((button) => {
      button.addEventListener("click", () => {
        const pressed = button.getAttribute("aria-pressed") !== "true";
        setDotState(button, pressed);
      });
    });
  root
    .querySelector<HTMLButtonElement>("[data-append-braille-cell]")
    ?.addEventListener("click", () => {
      insertBrailleMask(brailleMaskFromDots(selectedDots));
      selectedDots.clear();
      root
        .querySelectorAll<HTMLButtonElement>("[data-dot-toggle]")
        .forEach((button) => {
          setDotState(button, false);
        });
    });
  root
    .querySelector<HTMLButtonElement>("[data-append-braille-blank]")
    ?.addEventListener("click", () => {
      insertBrailleMask(0);
    });

  if (rawSource && perkinsInput) {
    const keyToDot: Record<string, number> = {
      f: 1,
      d: 2,
      s: 3,
      j: 4,
      k: 5,
      l: 6,
    };
    const pressedDotsForKeys = new Set<number>();
    let chordMask = 0;
    const flushChord = () => {
      if (chordMask) insertBrailleMask(chordMask);
      chordMask = 0;
      pressedDotsForKeys.clear();
    };
    rawSource.addEventListener("keydown", (event) => {
      if (!perkinsInput.checked) return;
      const dot = keyToDot[event.key.toLowerCase()];
      if (!dot) return;
      event.preventDefault();
      pressedDotsForKeys.add(dot);
      chordMask |= 1 << (dot - 1);
    });
    rawSource.addEventListener("keyup", (event) => {
      if (!perkinsInput.checked) return;
      const dot = keyToDot[event.key.toLowerCase()];
      if (!dot) return;
      event.preventDefault();
      pressedDotsForKeys.delete(dot);
      if (pressedDotsForKeys.size === 0) flushChord();
    });
    rawSource.addEventListener("blur", flushChord);
    perkinsInput.addEventListener("change", () => {
      if (!perkinsInput.checked) flushChord();
    });
  }

  updateAll();
  updateBrailleMode();
  for (const name of ["kanji", "vertical", "braille"]) {
    setPanelStatus(
      name,
      storageAvailable
        ? Object.keys(savedDraft).length
          ? "この端末の下書きを読み込みました"
          : "入力はこの端末に自動保存されます"
        : "ブラウザーの保存領域を使えません。ファイル保存をご利用ください",
    );
  }
}

document.addEventListener("astro:page-load", initializeAdminWritingTools);
initializeAdminWritingTools();
