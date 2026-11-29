import { describe, expect, it } from "vitest";
import { compareProductVersions, parseProductVersion } from "./product-version.mjs";

describe("product versions", () => {
  it("parses three and four part versions, padding the revision with zero", () => {
    expect(parseProductVersion("1.8.2")).toEqual([1, 8, 2, 0]);
    expect(parseProductVersion(" 1.8.2.38 ")).toEqual([1, 8, 2, 38]);
  });

  it("rejects values that are not plain numeric versions", () => {
    for (const value of ["1.8", "1.8.2.3.4", "1.8.x", "v1.8.2", "1.8.-2", "", null, 182]) {
      expect(parseProductVersion(value)).toBeNull();
    }
  });

  it("compares numerically across all four parts", () => {
    expect(compareProductVersions("1.7.2", "1.7.2.0")).toBe(0);
    expect(compareProductVersions("1.10.0.0", "1.9.99.0")).toBe(1);
    expect(compareProductVersions("2.0.0.0", "10.0.0.0")).toBe(-1);
    expect(compareProductVersions("1.8.2.38", "1.8.2.9")).toBe(1);
  });

  it("throws instead of ordering an invalid version", () => {
    expect(() => compareProductVersions("1.8.2", "latest")).toThrow(TypeError);
  });
});
