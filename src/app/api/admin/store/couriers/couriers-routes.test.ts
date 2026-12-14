import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { GET as LIST, POST as FETCH_LISTS } from "./route";
import { GET as LABEL } from "../orders/[id]/label/route";
import { POST as ACT } from "../orders/[id]/route";
import { StoreOrderSchema } from "@/lib/store-integration";

const session = { user: { id: "u1" } };
vi.mock("@/lib/api-auth", () => ({
  requireAdminSession: vi.fn(async () => ({ session })),
  requireSuperAdminSession: vi.fn(async () => ({ session })),
}));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() } }));
vi.mock("@/lib/audit", () => ({ logAdminAction: vi.fn() }));
vi.mock("@/lib/store-integration-server", () => ({ applyStoreOrder: vi.fn() }));

const shop = vi.fn();
const sent = () => shop.mock.calls.map(([url, init]) => [`${init.method ?? "GET"} ${new URL(url).pathname}`, init.body]);
const get = () => new NextRequest("http://localhost/x");
const id = (value: string) => ({ params: Promise.resolve({ id: value }) });

beforeEach(() => {
  process.env.STORE_API_URL = "http://shop.test:9000";
  process.env.STORE_API_KEY = "sk_test";
  shop.mockReset();
  vi.stubGlobal("fetch", shop);
});
afterEach(() => vi.unstubAllGlobals());

describe("courier routes", () => {
  it("reads the couriers and fetches the lists", async () => {
    shop.mockImplementation(async () => Response.json({ main: "zr" }));
    expect(await (await LIST()).json()).toEqual({ main: "zr" });
    await FETCH_LISTS(new NextRequest("http://localhost/x", { method: "POST", body: "{}" }));
    expect(sent().map(([call]) => call)).toEqual(["GET /admin/aqa/couriers", "POST /admin/aqa/delivery/places"]);
  });

  it("opens a label only at an https address", async () => {
    shop.mockResolvedValueOnce(Response.json({ url: "https://courier.test/l/1" }));
    const answer = await LABEL(get(), id("order_a"));
    expect([answer.status, answer.headers.get("location")]).toEqual([307, "https://courier.test/l/1"]);
    shop.mockResolvedValueOnce(Response.json({ url: "javascript:alert(1)" }));
    expect((await LABEL(get(), id("order_a"))).status).toBe(502);
    expect((await LABEL(get(), id("../x"))).status).toBe(404);
  });

  it("sends the courier and the commune with ship, and asks for a status", async () => {
    shop.mockImplementation(async () => Response.json({ order: { state: "shipped" } }));
    const act = (body: object) =>
      ACT(new NextRequest("http://localhost/x", { method: "POST", body: JSON.stringify(body) }), id("order_a"));
    await act({ action: "ship", courier: "zr", commune: "Hydra", tracking_number: "" });
    await act({ action: "track", courier: "zr" });
    expect(sent()).toEqual([
      ["POST /admin/aqa/orders/order_a/ship", JSON.stringify({ courier: "zr", commune: "Hydra" })],
      ["POST /admin/aqa/orders/order_a/track", JSON.stringify({})],
    ]);
  });

  it("keeps the office and the courier of an order", () => {
    const parsed = StoreOrderSchema.shape;
    const delivery = { method: "desk", wilaya: null, commune: "", address: "", office: { id: "h1", name: "Bureau" } };
    expect(parsed.delivery.parse(delivery)).toEqual(delivery);
    const courier = { id: "zr", status: "returning", status_text: "Retour" };
    expect(parsed.courier.parse(courier)).toEqual(courier);
  });
});
