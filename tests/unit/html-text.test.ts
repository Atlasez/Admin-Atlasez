import { describe, expect, it } from "vitest";
import { htmlText } from "../../scripts/lib/html-text.mjs";

describe("HTML fragment text extraction", () => {
  it("decodes entities once and keeps line breaks as spaces", () => {
    expect(
      htmlText("<p>運営 &amp; 編集<br>担当 &amp;lt;script&amp;gt;</p>"),
    ).toBe("運営 & 編集 担当 &lt;script&gt;");
  });

  it("does not include script or style element contents", () => {
    expect(
      htmlText(
        '<p>表示<script>alert("x")</script><style>.secret{}</style>本文</p>',
      ),
    ).toBe("表示本文");
  });
});
