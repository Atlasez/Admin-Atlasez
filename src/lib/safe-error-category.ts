/** Return only a stable error category, never the exception message or stack. */
export type SafeErrorCategory =
  | "dom_exception"
  | "type_error"
  | "range_error"
  | "syntax_error"
  | "uri_error"
  | "error"
  | "null"
  | "other";

export const safeErrorCategory = (error: unknown): SafeErrorCategory => {
  try {
    if (typeof DOMException !== "undefined" && error instanceof DOMException)
      return "dom_exception";
    if (error instanceof TypeError) return "type_error";
    if (error instanceof RangeError) return "range_error";
    if (error instanceof SyntaxError) return "syntax_error";
    if (error instanceof URIError) return "uri_error";
    if (error instanceof Error) return "error";
    if (error === null) return "null";
    return "other";
  } catch {
    return "other";
  }
};
