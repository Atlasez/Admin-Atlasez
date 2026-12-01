import { describe, expect, it } from "vitest";
import { kanaToJapaneseBraille } from "../../src/lib/japanese-braille";

describe("kanaToJapaneseBraille", () => {
  it("maps the vowel row and common kana to six-dot cells", () => {
    expect(kanaToJapaneseBraille("あいうえお").braille).toBe("⠁⠃⠉⠋⠊");
    expect(kanaToJapaneseBraille("かさたなはまらわをん").braille).toBe(
      "⠡⠱⠕⠅⠥⠵⠑⠄⠔⠴",
    );
  });

  it("uses prefix cells for voiced sounds and contracted sounds", () => {
    expect(kanaToJapaneseBraille("がぱきゃぎゃぴゃっー").braille).toBe(
      "⠐⠡⠠⠥⠈⠡⠘⠡⠨⠥⠂⠒",
    );
  });

  it("converts katakana and numbers while retaining word spaces", () => {
    expect(kanaToJapaneseBraille("キョー 2024").braille).toBe("⠈⠪⠒⠀⠼⠃⠚⠃⠙");
  });

  it("adds a separator when a number is followed by an ambiguous kana", () => {
    expect(kanaToJapaneseBraille("1あ").braille).toBe("⠼⠁⠤⠁");
  });

  it("keeps unsupported characters visible and reports them", () => {
    expect(kanaToJapaneseBraille("漢字A")).toEqual({
      braille: "漢字A",
      unsupported: ["漢", "字", "A"],
    });
  });
});
