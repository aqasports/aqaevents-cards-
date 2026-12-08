/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";
import { PATCH, DELETE } from "./[id]/route";
import { requireAdminSession } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { formatSaleNotes } from "@/lib/swim-equipment-utils";

vi.mock("@/lib/api-auth", () => ({ requireAdminSession: vi.fn() }));
vi.mock("@/lib/logger", () => ({ logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() } }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    swimEquipmentSale: { findMany: vi.fn(), findUnique: vi.fn(), update: vi.fn(), delete: vi.fn() },
    swimEquipmentArticle: { findMany: vi.fn(), findUnique: vi.fn() },
  },
}));

const row = (id: string, soldAt: string, notes: string | null = null) => ({
  id,
  article: "cap",
  clientName: "A",
  clientPhone: "",
  leadId: null,
  sellPrice: 1000,
  costPrice: 600,
  quantity: 1,
  notes,
  soldAt: new Date(soldAt),
});

/** Answers like the database: a soldAt range in `where` is applied. */
function stored(rows: ReturnType<typeof row>[]) {
  vi.mocked(prisma.swimEquipmentSale.findMany).mockImplementation((async ({ where }: any) =>
    rows.filter(
      (r) =>
        (!where?.soldAt?.gte || r.soldAt >= where.soldAt.gte) && (!where?.soldAt?.lte || r.soldAt <= where.soldAt.lte)
    )) as any);
}

const list = async (query: string) => (await GET(new NextRequest(`http://localhost/api/admin/swim/equipment?${query}`))).json();
const params = { params: Promise.resolve({ id: "s1" }) };
const saleBody = { article: "cap", clientName: "A", clientPhone: "", sellPrice: 1000, costPrice: 600, quantity: 1 };
const patch = () =>
  PATCH(new NextRequest("http://localhost/x", { method: "PATCH", body: JSON.stringify(saleBody) }), params);
const remove = () => DELETE(new NextRequest("http://localhost/x", { method: "DELETE" }), params);

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(requireAdminSession).mockResolvedValue({ session: { user: { id: "admin-1" } } as any, error: null });
  vi.mocked(prisma.swimEquipmentArticle.findUnique).mockResolvedValue({ code: "cap", active: true } as any);
});

describe("pool sales through the sales routes, as before online orders", () => {
  it("a period keeps the sales made in it", async () => {
    stored([row("s1", "2026-12-01T10:00:00Z"), row("s2", "2027-01-02T10:00:00Z")]);
    const json = await list("from=2027-01-01&to=2027-01-31");
    expect(json.sales.map((s: any) => s.id)).toEqual(["s2"]);
    expect(json.stats).toMatchObject({ totalSalesRevenue: 1000, totalUnitsSold: 1 });
  });

  it("a pool sale can be edited and deleted", async () => {
    vi.mocked(prisma.swimEquipmentSale.findUnique).mockResolvedValue(row("s1", "2026-12-01T10:00:00Z") as any);
    vi.mocked(prisma.swimEquipmentSale.update).mockResolvedValue({ id: "s1" } as any);
    expect((await patch()).status).toBe(200);
    expect((await remove()).status).toBe(200);
    expect(prisma.swimEquipmentSale.delete).toHaveBeenCalled();
  });
});

describe("online order rows", () => {
  const notes = (meta: Record<string, unknown>) => formatSaleNotes({ bundleId: "store:o1", ...meta });
  const paid = notes({ receivedDA: 700, receivedAt: "2027-01-03T09:00:00Z" });

  it("belong to the period their money arrived in, and count what was received", async () => {
    stored([row("s1", "2026-12-01T10:00:00Z", paid), row("s2", "2026-12-01T10:00:00Z", notes({ saleStatus: "reserved" }))]);
    const jan = await list("from=2027-01-01&to=2027-01-31");
    expect(jan.sales.map((s: any) => s.id)).toEqual(["s1"]);
    expect(jan.stats).toMatchObject({ totalSalesRevenue: 700, totalCost: 600 });
    const dec = await list("from=2026-12-01&to=2026-12-31");
    expect(dec.sales.map((s: any) => s.id)).toEqual(["s2"]);
    expect(dec.stats).toMatchObject({ totalSalesRevenue: 0, totalUnitsSold: 0 });
  });

  it("cannot be edited or deleted here: the store is where they change", async () => {
    vi.mocked(prisma.swimEquipmentSale.findUnique).mockResolvedValue(row("s1", "2026-12-01T10:00:00Z", paid) as any);
    expect((await patch()).status).toBe(409);
    expect((await remove()).status).toBe(409);
    expect(prisma.swimEquipmentSale.update).not.toHaveBeenCalled();
    expect(prisma.swimEquipmentSale.delete).not.toHaveBeenCalled();
  });
});
