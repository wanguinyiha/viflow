// @vitest-environment node
import { describe, it, expect } from "vitest";
import manifest from "@/app/manifest";

describe("web app manifest", () => {
  const m = manifest();

  it("is installable", () => {
    expect(m.name).toContain("ViFlow");
    expect(m.short_name).toBe("ViFlow");
    expect(m.start_url).toBe("/");
    expect(m.scope).toBe("/");
    expect(m.display).toBe("standalone");
  });

  it("uses the blue-white palette", () => {
    expect(m.theme_color).toBe("#12294A");
    expect(m.background_color).toBe("#F6F9FE");
  });

  it("ships vector plus PNG icons including a maskable one", () => {
    const icons = m.icons ?? [];
    const srcs = icons.map((icon) => icon.src);
    expect(srcs).toContain("/icon.svg");
    expect(srcs).toContain("/icon-192.png");
    expect(srcs).toContain("/icon-512.png");
    const maskable = icons.find((icon) => icon.purpose === "maskable");
    expect(maskable?.src).toBe("/icon-maskable-512.png");
  });
});
