import { execFileSync } from "child_process";
import { readFileSync } from "fs";
import { describe, expect, it } from "vitest";

const filesWith = (text: string) =>
  execFileSync("git", ["grep", "-lF", text, "--", "src", ":!*.test.ts"], { encoding: "utf8" }).split("\n").filter(Boolean);

describe("event subscribers", () => {
  it("are loaded by every file that sends an event, or credits and invoices are not recorded", () => {
    const senders = filesWith("eventBus.emit(").filter((f) => f !== "src/modules/subscribers.ts");
    expect(senders.length).toBeGreaterThan(0);
    expect(filesWith('import "@/modules/subscribers"')).toEqual(senders);
  });

  it("are not loaded by the database module: that loop took the live server down on 2026-12-29", () => {
    expect(readFileSync("src/lib/prisma.ts", "utf8")).not.toContain('"@/modules');
  });
});
