import { describe, expect, it } from "vitest";
import { appVersion, newer } from "./AppUpdate";

describe("app update check", () => {
  it("reads the app's version from the user agent", () => {
    expect(appVersion("Mozilla/5.0 (Linux; Android 14) Chrome/131 Mobile SxSOverlay/0.4.0")).toBe("0.4.0");
    expect(appVersion("Mozilla/5.0 Chrome/131 SxSOverlay/0.3")).toBe("0.3");
    expect(appVersion("Mozilla/5.0 Chrome/131")).toBeNull();
  });
  it("compares versions", () => {
    expect(newer("v0.4.0", "0.3")).toBe(true);
    expect(newer("v0.4.0", "0.4.0")).toBe(false);
    expect(newer("v0.4.1", "0.4")).toBe(true);
    expect(newer("v0.3.0", "0.4.0")).toBe(false);
    expect(newer("v1.0.0", "0.9.9")).toBe(true);
  });
});
