import { fromHtml } from "hast-util-from-html";

export function htmlText(fragment) {
  const extractText = (node) => {
    if (node.type === "text") return node.value;
    if (node.type === "element") {
      if (node.tagName === "script" || node.tagName === "style") return "";
      if (node.tagName === "br") return " ";
    }
    if ("children" in node) return node.children.map(extractText).join("");
    return "";
  };

  return extractText(fromHtml(fragment, { fragment: true }))
    .replace(/\s+/g, " ")
    .trim();
}
