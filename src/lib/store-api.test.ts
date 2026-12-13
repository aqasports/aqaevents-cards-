import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { storeConfigured, storeFetch, StoreRefused, StoreUnavailable } from "./store-api";

const shop = vi.fn();

beforeEach(() => {
  shop.mockReset();
  vi.stubGlobal("fetch", shop);
  vi.stubEnv("STORE_API_URL", "http://shop.test:9000/");
  vi.stubEnv("STORE_API_KEY", "sk_test");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("storeConfigured", () => {
  it("needs both the address and the key", () => {
    expect(storeConfigured()).toBe(true);
    vi.stubEnv("STORE_API_KEY", "");
    expect(storeConfigured()).toBe(false);
    vi.stubEnv("STORE_API_KEY", "sk_test");
    vi.stubEnv("STORE_API_URL", "");
    expect(storeConfigured()).toBe(false);
  });
});

describe("storeFetch", () => {
  it("calls the store with the key as Basic auth and an 8 second limit", async () => {
    const limit = vi.spyOn(AbortSignal, "timeout");
    shop.mockResolvedValue(Response.json({ stock: [] }));
    await expect(storeFetch("/admin/aqa/stock?code=a")).resolves.toEqual({ stock: [] });
    const [url, init] = shop.mock.calls[0];
    expect(url).toBe("http://shop.test:9000/admin/aqa/stock?code=a");
    expect(new Headers(init.headers).get("authorization")).toBe(`Basic ${Buffer.from("sk_test:").toString("base64")}`);
    expect(new Headers(init.headers).get("content-type")).toBe("application/json");
    expect(init.cache).toBe("no-store");
    expect(limit).toHaveBeenCalledWith(8000);
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("says the store is unavailable for a network error, a timeout, a server error or an unreadable answer", async () => {
    shop.mockRejectedValueOnce(new TypeError("fetch failed"));
    shop.mockRejectedValueOnce(new DOMException("too slow", "TimeoutError"));
    shop.mockResolvedValueOnce(new Response("boom", { status: 502 }));
    shop.mockResolvedValueOnce(new Response("<html>", { status: 200 }));
    for (let i = 0; i < 4; i++) await expect(storeFetch("/x")).rejects.toBeInstanceOf(StoreUnavailable);
  });

  it("leaves the content type of a file upload to fetch, which adds the boundary", async () => {
    shop.mockResolvedValue(Response.json({}));
    await storeFetch("/admin/uploads", { method: "POST", body: new FormData() });
    const headers = new Headers(shop.mock.calls[0][1].headers);
    expect(headers.get("content-type")).toBeNull();
    expect(headers.get("authorization")).toBeTruthy();
  });

  it("passes on the code of a refusal", async () => {
    shop.mockResolvedValue(Response.json({ type: "not_found", message: "unknown_sku" }, { status: 404 }));
    const refusal = await storeFetch("/x").catch((error) => error);
    expect(refusal).toBeInstanceOf(StoreRefused);
    expect(refusal).toMatchObject({ code: "unknown_sku", status: 404 });
  });

  it("never calls anything when the store is not connected", async () => {
    vi.stubEnv("STORE_API_URL", "");
    await expect(storeFetch("/x")).rejects.toBeInstanceOf(StoreUnavailable);
    expect(shop).not.toHaveBeenCalled();
  });
});
