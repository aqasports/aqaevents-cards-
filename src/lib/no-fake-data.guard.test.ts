// Guard: production source must never carry fake, demo or invented business data.
// Test files may use fixtures. Anything else matching these patterns fails the build.
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const SRC_ROOT = path.resolve(__dirname, "..");

function listSourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      listSourceFiles(full, out);
    } else if (/\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name)) {
      out.push(full);
    }
  }
  return out;
}

// Fake-data markers in production code.
const FAKE_DATA = /@faker-js|lorem ipsum|\bdummy\b|\bfake(Data|Members?|Payments?|Clients?|Coach(es)?|Sales?|Expenses?)\w*|\bmock(Data|Members?|Payments?|Clients?|Coach(es)?|Sales?|Expenses?)\b/i;

// Money amounts that must come from recorded data or admin settings, never from a literal
// inside the swim accounting engine (old coach rates, fallback prices, fallback pool cost).
const INVENTED_MONEY = /\b(21900|39900|54900|7800|13000|12000|9000|1500)\b/;

describe("no fake or invented data in production source", () => {
  const files = listSourceFiles(SRC_ROOT);

  it("finds source files to scan", () => {
    expect(files.length).toBeGreaterThan(50);
  });

  it("contains no fake-data markers outside test files", () => {
    const offenders = files
      .filter((f) => FAKE_DATA.test(readFileSync(f, "utf8")))
      .map((f) => path.relative(SRC_ROOT, f));
    expect(offenders).toEqual([]);
  });

  it("keeps hardcoded money amounts out of the swim accounting engine", () => {
    const accounting = files.filter((f) => /swim-finance[^/\\]*\.ts$/.test(f));
    expect(accounting.length).toBeGreaterThan(0);
    const offenders = accounting
      .filter((f) => INVENTED_MONEY.test(readFileSync(f, "utf8")))
      .map((f) => path.relative(SRC_ROOT, f));
    expect(offenders).toEqual([]);
  });
});
