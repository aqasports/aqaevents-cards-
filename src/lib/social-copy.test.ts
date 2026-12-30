import { readdirSync, readFileSync } from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

const read = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8");

describe("feed screens shared by the two apps", () => {
  const files = readdirSync(path.join(process.cwd(), "coach-mobile/src/social")).sort();

  it("both apps have the same files", () => {
    expect(readdirSync(path.join(process.cwd(), "members-mobile/src/social")).sort()).toEqual(files);
  });

  it.each(files.filter((f) => f !== "host.tsx"))("%s is identical in both apps", (file) => {
    expect(read(`members-mobile/src/social/${file}`)).toBe(read(`coach-mobile/src/social/${file}`));
  });

  it("has every text in French, English and Arabic", () => {
    const source = read("coach-mobile/src/social/texts.ts");
    const keysOf = (locale: string) => {
      const block = source.match(new RegExp(`\\n  ${locale}: \\{([\\s\\S]*?)\\n  \\}`))?.[1] ?? "";
      return [...block.matchAll(/^ {4}(\w+):/gm)].map((m) => m[1]).sort();
    };
    expect(keysOf("fr").length).toBeGreaterThan(20);
    expect(keysOf("en")).toEqual(keysOf("fr"));
    expect(keysOf("ar")).toEqual(keysOf("fr"));
  });
});
