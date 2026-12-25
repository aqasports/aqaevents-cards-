import { afterEach, describe, expect, it, vi } from "vitest";
import { createVersionedSaver } from "./versioned-save";

const ok = (version: string) => new Response(JSON.stringify({ version }), { status: 200 });
const sentVersions = (mock: ReturnType<typeof vi.fn>) =>
  mock.mock.calls.map((c) => JSON.parse((c[1] as RequestInit).body as string).baseVersion);

afterEach(() => vi.unstubAllGlobals());

describe("createVersionedSaver", () => {
  it("sends quick saves one after the other, each with the version the last one returned", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(ok("v1")).mockResolvedValueOnce(ok("v2"));
    vi.stubGlobal("fetch", fetchMock);
    const saver = createVersionedSaver("/x");
    await Promise.all([saver.save({ a: 1 }), saver.save({ a: 2 })]);
    expect(sentVersions(fetchMock)).toEqual([null, "v1"]);
  });

  it("stays out of date after a refusal until the screen reloads", async () => {
    const fetchMock = vi.fn().mockImplementation(async () => new Response("{}", { status: 409 }));
    vi.stubGlobal("fetch", fetchMock);
    const saver = createVersionedSaver("/x");
    saver.setVersion("v1");
    await expect(saver.save({})).resolves.toBe("stale");
    await saver.save({});
    expect(sentVersions(fetchMock)[1]).not.toBe("v1");
  });

});
