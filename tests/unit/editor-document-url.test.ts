import { describe, expect, it } from "vitest";
import { buildEditorDocumentUrl } from "../../src/lib/editor-document-url";

describe("editor document URL builder", () => {
  it("keeps untrusted document IDs in one encoded same-origin parameter", () => {
    const documentId = 'doc-1&next=https://attacker.example/#" onmouseover="x';
    const url = buildEditorDocumentUrl(documentId, "https://admin.atlasez.org");

    expect(url.origin).toBe("https://admin.atlasez.org");
    expect(url.pathname).toBe("/admin/editor/");
    expect([...url.searchParams.entries()]).toEqual([["document", documentId]]);
  });
});
