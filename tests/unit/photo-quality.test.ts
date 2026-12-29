import { describe, expect, it } from "vitest";
import { measurePhoto, photoAdvice } from "@/lib/photo-quality";

const SIDE = 64;
/** A grey picture where each dot has the value that `at` gives. */
function picture(at: (x: number, y: number) => number) {
  const rgba: number[] = [];
  for (let y = 0; y < SIDE; y++) {
    for (let x = 0; x < SIDE; x++) rgba.push(at(x, y), at(x, y), at(x, y), 255);
  }
  return measurePhoto(rgba, SIDE, SIDE);
}
/** Stripes as on a printed card, between `dark` and `light`. */
const stripes = (dark: number, light: number) => (x: number) => (x % 8 < 4 ? dark : light);

describe("advice about a photo", () => {
  it("has nothing to say about a sharp photo in good light", () => {
    expect(photoAdvice(picture(stripes(60, 200)))).toBeNull();
  });

  it.each([
    ["too dark", stripes(0, 60)],
    ["too bright", stripes(220, 255)],
    // The same brightness as the good photo, but it changes slowly.
    ["blurred", (x: number) => 130 + 60 * Math.sin(x / 10)],
  ])("notices a photo that is %s", (problem, at) => {
    expect(photoAdvice(picture(at))).toContain(problem);
  });

  it("measures brightness as the eye sees it", () => {
    expect(measurePhoto([0, 255, 0, 255], 1, 1).brightness).toBeCloseTo(149.7, 0);
    expect(measurePhoto([], 0, 0)).toEqual({ brightness: 0, sharpness: 0 });
  });
});
