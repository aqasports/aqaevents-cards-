import { describe, expect, it } from "vitest";
import { wrapFocusTarget } from "./dialog-focus";

describe("wrapFocusTarget", () => {
  const items = ["a", "b", "c"];

  it("wraps Tab from the last element to the first", () => {
    expect(wrapFocusTarget(items, "c", false)).toBe("a");
  });

  it("wraps Shift+Tab from the first element to the last", () => {
    expect(wrapFocusTarget(items, "a", true)).toBe("c");
  });

  it("lets the browser move focus between middle elements", () => {
    expect(wrapFocusTarget(items, "b", false)).toBeNull();
    expect(wrapFocusTarget(items, "b", true)).toBeNull();
  });

  it("pulls focus back inside when it sits outside the dialog", () => {
    expect(wrapFocusTarget(items, null, false)).toBe("a");
    expect(wrapFocusTarget(items, "outside", true)).toBe("c");
  });

  it("does nothing when the dialog has no focusable elements", () => {
    expect(wrapFocusTarget([], "x", false)).toBeNull();
  });
});
