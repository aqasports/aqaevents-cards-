import { describe, expect, it } from "vitest";
import { clampView, cropRect } from "../../coach-mobile/src/media/crop-rect";

const START = { zoom: 1, x: 0, y: 0 };

describe("coach photo crop", () => {
  it("takes the centre square when nothing moved", () => {
    expect(cropRect(START, 1440, 1920, 300)).toEqual({ originX: 0, originY: 240, width: 1440, height: 1440 });
  });

  it("moving the photo down shows its top", () => {
    expect(cropRect({ ...START, y: 9999 }, 1440, 1920, 300).originY).toBe(0);
    expect(cropRect({ ...START, y: -9999 }, 1440, 1920, 300).originY).toBe(480);
  });

  it("never leaves the photo, whatever the zoom and the shape", () => {
    for (const [w, h] of [[1440, 1920], [1920, 1080], [37, 41], [1, 1]]) {
      for (const zoom of [0.2, 1, 1.37, 4, 50]) {
        for (const move of [-1e6, -33.3, 0, 12.7, 1e6]) {
          const r = cropRect({ zoom, x: move, y: -move }, w, h, 327.5);
          expect(r.width).toBeGreaterThanOrEqual(0);
          expect(r.originX).toBeGreaterThanOrEqual(0);
          expect(r.originY).toBeGreaterThanOrEqual(0);
          expect(r.originX + r.width).toBeLessThanOrEqual(w);
          expect(r.originY + r.height).toBeLessThanOrEqual(h);
        }
      }
    }
  });

  it("keeps the square covered", () => {
    expect(clampView({ zoom: 1, x: 80, y: 80 }, 1000, 1000, 300)).toEqual({ zoom: 1, x: 0, y: 0 });
  });
});
