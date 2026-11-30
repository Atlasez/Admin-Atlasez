/** Japanese six-dot braille patterns for a learning-oriented kana editor. */

const toBraille = (mask: number): string => String.fromCodePoint(0x2800 + mask);

const dots = (...numbers: number[]): number =>
  numbers.reduce((mask, number) => mask | (1 << (number - 1)), 0);

const vowels = {
  あ: dots(1),
  い: dots(1, 2),
  う: dots(1, 4),
  え: dots(1, 2, 4),
  お: dots(2, 4),
} as const;

const rowDots: Record<string, number> = {
  か: dots(6),
  さ: dots(5, 6),
  た: dots(3, 5),
  な: dots(3),
  は: dots(3, 6),
  ま: dots(3, 5, 6),
  ら: dots(5),
};

const baseKana: Record<string, number> = {
  ...vowels,
  か: vowels.あ | rowDots.か,
  き: vowels.い | rowDots.か,
  く: vowels.う | rowDots.か,
  け: vowels.え | rowDots.か,
  こ: vowels.お | rowDots.か,
  さ: vowels.あ | rowDots.さ,
  し: vowels.い | rowDots.さ,
  す: vowels.う | rowDots.さ,
  せ: vowels.え | rowDots.さ,
  そ: vowels.お | rowDots.さ,
  た: vowels.あ | rowDots.た,
  ち: vowels.い | rowDots.た,
  つ: vowels.う | rowDots.た,
  て: vowels.え | rowDots.た,
  と: vowels.お | rowDots.た,
  な: vowels.あ | rowDots.な,
  に: vowels.い | rowDots.な,
  ぬ: vowels.う | rowDots.な,
  ね: vowels.え | rowDots.な,
  の: vowels.お | rowDots.な,
  は: vowels.あ | rowDots.は,
  ひ: vowels.い | rowDots.は,
  ふ: vowels.う | rowDots.は,
  へ: vowels.え | rowDots.は,
  ほ: vowels.お | rowDots.は,
  ま: vowels.あ | rowDots.ま,
  み: vowels.い | rowDots.ま,
  む: vowels.う | rowDots.ま,
  め: vowels.え | rowDots.ま,
  も: vowels.お | rowDots.ま,
  や: dots(3, 4),
  ゆ: dots(3, 4, 6),
  よ: dots(3, 4, 5),
  ら: vowels.あ | rowDots.ら,
  り: vowels.い | rowDots.ら,
  る: vowels.う | rowDots.ら,
  れ: vowels.え | rowDots.ら,
  ろ: vowels.お | rowDots.ら,
  わ: dots(3),
  を: dots(3, 5),
  ん: dots(3, 5, 6),
};

const voicedKana: Record<string, string> = {
  が: "か",
  ぎ: "き",
  ぐ: "く",
  げ: "け",
  ご: "こ",
  ざ: "さ",
  じ: "し",
  ず: "す",
  ぜ: "せ",
  ぞ: "そ",
  だ: "た",
  ぢ: "ち",
  づ: "つ",
  で: "て",
  ど: "と",
  ば: "は",
  び: "ひ",
  ぶ: "ふ",
  べ: "へ",
  ぼ: "ほ",
};

const semiVoicedKana: Record<string, string> = {
  ぱ: "は",
  ぴ: "ひ",
  ぷ: "ふ",
  ぺ: "へ",
  ぽ: "ほ",
};

const yoonBase: Record<string, Record<string, string>> = {
  き: { ゃ: "か", ゅ: "く", ょ: "こ" },
  ぎ: { ゃ: "か", ゅ: "く", ょ: "こ" },
  し: { ゃ: "さ", ゅ: "す", ょ: "そ" },
  じ: { ゃ: "さ", ゅ: "す", ょ: "そ" },
  ち: { ゃ: "た", ゅ: "つ", ょ: "と" },
  ぢ: { ゃ: "た", ゅ: "つ", ょ: "と" },
  に: { ゃ: "な", ゅ: "ぬ", ょ: "の" },
  ひ: { ゃ: "は", ゅ: "ふ", ょ: "ほ" },
  び: { ゃ: "は", ゅ: "ふ", ょ: "ほ" },
  ぴ: { ゃ: "は", ゅ: "ふ", ょ: "ほ" },
  み: { ゃ: "ま", ゅ: "む", ょ: "も" },
  り: { ゃ: "ら", ゅ: "る", ょ: "ろ" },
};

const punctuation: Record<string, number> = {
  っ: dots(2),
  ー: dots(2, 5),
  "、": dots(2),
  "。": dots(2, 5, 6),
  "「": dots(3, 6),
  "」": dots(3, 6),
  "（": dots(2, 3, 5, 6),
  "）": dots(2, 3, 5, 6),
  "?": dots(2, 3, 6),
  "!": dots(2, 3, 5),
};

const numberCells: Record<string, number> = {
  "1": vowels.あ,
  "2": vowels.い,
  "3": vowels.う,
  "4": dots(1, 4, 5),
  "5": dots(1, 5),
  "6": vowels.え,
  "7": dots(1, 2, 4, 5),
  "8": dots(1, 2, 5),
  "9": vowels.お,
  "0": dots(2, 4, 5),
};

const numberSign = dots(3, 4, 5, 6);
const voicedSign = dots(5);
const semiVoicedSign = dots(6);
const yoonSign = dots(4);
const voicedYoonSign = dots(4, 5);
const semiVoicedYoonSign = dots(4, 6);
const numberSeparator = dots(3, 6);
const numberAmbiguousKana = new Set([
  "あ",
  "い",
  "う",
  "え",
  "お",
  "ら",
  "り",
  "る",
  "れ",
  "ろ",
]);

const toHiragana = (character: string): string => {
  const code = character.codePointAt(0) ?? 0;
  return code >= 0x30a1 && code <= 0x30f6
    ? String.fromCodePoint(code - 0x60)
    : character;
};

export interface JapaneseBrailleResult {
  braille: string;
  unsupported: string[];
}

/**
 * Convert directly entered kana and basic symbols into Japanese six-dot braille.
 * This intentionally does not infer kanji readings, word breaks, or particle usage.
 */
export function kanaToJapaneseBraille(input: string): JapaneseBrailleResult {
  const source = [...input.normalize("NFKC").replace(/\r\n?/g, "\n")].map(
    toHiragana,
  );
  const result: string[] = [];
  const unsupported = new Set<string>();

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (character === "\n") {
      result.push("\n");
      continue;
    }
    if (/\s/u.test(character)) {
      result.push(toBraille(0));
      continue;
    }

    if (/\d/u.test(character)) {
      const digits: string[] = [];
      while (index < source.length && /\d/u.test(source[index])) {
        digits.push(source[index]);
        index += 1;
      }
      index -= 1;
      result.push(toBraille(numberSign));
      result.push(...digits.map((digit) => toBraille(numberCells[digit])));
      if (numberAmbiguousKana.has(source[index + 1] ?? "")) {
        result.push(toBraille(numberSeparator));
      }
      continue;
    }

    const next = source[index + 1] ?? "";
    const yoonDots = yoonBase[character]?.[next];
    if (yoonDots) {
      const prefix = semiVoicedKana[character]
        ? semiVoicedYoonSign
        : voicedKana[character]
          ? voicedYoonSign
          : yoonSign;
      result.push(toBraille(prefix), toBraille(baseKana[yoonDots]));
      index += 1;
      continue;
    }

    const voicedBase = voicedKana[character];
    if (voicedBase) {
      result.push(toBraille(voicedSign), toBraille(baseKana[voicedBase]));
      continue;
    }
    const semiVoicedBase = semiVoicedKana[character];
    if (semiVoicedBase) {
      result.push(
        toBraille(semiVoicedSign),
        toBraille(baseKana[semiVoicedBase]),
      );
      continue;
    }
    if (Object.hasOwn(baseKana, character)) {
      result.push(toBraille(baseKana[character]));
      continue;
    }
    if (Object.hasOwn(punctuation, character)) {
      result.push(toBraille(punctuation[character]));
      continue;
    }

    unsupported.add(character);
    result.push(character);
  }

  return { braille: result.join(""), unsupported: [...unsupported] };
}
