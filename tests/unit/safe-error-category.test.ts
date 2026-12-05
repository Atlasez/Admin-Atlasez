import { describe, expect, it } from "vitest";
import { safeErrorCategory } from "../../src/lib/safe-error-category";

describe("safeErrorCategory", () => {
  it("returns a stable category without exposing an exception message", () => {
    const privateDetail = "synthetic-applicant@example.test";
    const result = safeErrorCategory(new Error(privateDetail));

    expect(result).toBe("error");
    expect(result).not.toContain(privateDetail);
  });

  it("categorizes common error types without returning their contents", () => {
    expect(safeErrorCategory(new TypeError("private input"))).toBe(
      "type_error",
    );
    expect(safeErrorCategory(new RangeError("private input"))).toBe(
      "range_error",
    );
    expect(safeErrorCategory(new SyntaxError("private input"))).toBe(
      "syntax_error",
    );
    expect(safeErrorCategory(null)).toBe("null");
    expect(safeErrorCategory({ message: "private input" })).toBe("other");
  });

  it("does not throw when an untrusted value traps prototype inspection", () => {
    const hostileValue = new Proxy(
      {},
      {
        getPrototypeOf() {
          throw new Error("private proxy detail");
        },
      },
    );

    expect(safeErrorCategory(hostileValue)).toBe("other");
  });
});
