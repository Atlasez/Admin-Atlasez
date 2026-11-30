export function buildEditorDocumentUrl(documentId: string, origin: string) {
  const url = new URL("/admin/editor/", origin);
  url.searchParams.set("document", documentId);
  return url;
}
