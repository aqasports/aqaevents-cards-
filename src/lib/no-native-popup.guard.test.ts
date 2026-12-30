import { readdirSync, readFileSync, statSync } from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

/** Owner's rule: only our own designed dialogs, sheets and toasts, never those of the phone or the browser. */
const ROOTS = ["src", "coach-mobile/app", "coach-mobile/src", "members-mobile/app", "members-mobile/src"];
const POPUP = new RegExp(
  [
    String.raw`\bAlert\.(alert|prompt)\b`,
    String.raw`\b(ToastAndroid|ActionSheetIOS|DateTimePickerAndroid)\b`,
    String.raw`\bShare\.share\(`,
    String.raw`\b(window|globalThis)\.(alert|confirm|prompt)\b`,
    // A bare alert("..."), not a method or a local function called with something else.
    String.raw`(?<![\w.$])(alert|confirm|prompt)\(\s*["'\`]`,
  ].join("|")
);

function filesIn(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const file = path.join(dir, name);
    if (statSync(file).isDirectory()) return name === "node_modules" ? [] : filesIn(file);
    return /\.tsx?$/.test(name) && !name.includes(".test.") ? [file] : [];
  });
}

describe("no native popup", () => {
  it.each(ROOTS)("%s has none", (root) => {
    const found = filesIn(path.join(process.cwd(), root)).filter((file) => POPUP.test(readFileSync(file, "utf8")));
    expect(found.map((file) => path.relative(process.cwd(), file))).toEqual([]);
  }, 30_000);

  it("recognises one", () => {
    expect(POPUP.test('Alert.alert("x")')).toBe(true);
    expect(POPUP.test('if (confirm("Delete?")) go()')).toBe(true);
    expect(POPUP.test('await ask({ title })')).toBe(false);
  });
});
