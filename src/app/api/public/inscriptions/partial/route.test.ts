/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "./route";
import { POST as submitInscription } from "../route";
import { prisma } from "@/lib/prisma";

vi.mock("@/lib/prisma", () => ({
  prisma: {
    swimLead: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
  },
}));

vi.mock("@/lib/rate-limit", () => ({
  getClientIp: vi.fn().mockReturnValue("127.0.0.1"),
  checkAndIncrement: vi.fn().mockResolvedValue({ limited: false }),
}));

vi.mock("@/lib/logger", () => ({
  logger: { error: vi.fn(), info: vi.fn(), warn: vi.fn() },
}));

function request(body: Record<string, unknown>) {
  return new NextRequest("http://localhost:3000/api/public/inscriptions/partial", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

const step1 = { fullName: "Karim Test", phone: "0550123456", category: "men", city: "Alger" };

describe("step 1 leads (/api/public/inscriptions/partial)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(prisma.swimLead.findFirst).mockResolvedValue(null);
    vi.mocked(prisma.swimLead.create).mockResolvedValue({ id: "new" } as any);
    vi.mocked(prisma.swimLead.update).mockResolvedValue({ id: "old" } as any);
  });

  it("rejects a missing name or a short phone", async () => {
    for (const body of [{ phone: "0550123456" }, { fullName: "Karim", phone: "123" }]) {
      expect((await POST(request(body))).status).toBe(400);
    }
    expect(prisma.swimLead.create).not.toHaveBeenCalled();
  });

  it("creates an incomplete lead", async () => {
    expect((await POST(request(step1))).status).toBe(201);
    expect(vi.mocked(prisma.swimLead.create).mock.calls[0][0].data).toMatchObject({
      fullName: "Karim Test",
      category: "homme",
      formula: "",
      status: "incomplete",
    });
  });

  it("updates the same incomplete lead instead of adding another", async () => {
    vi.mocked(prisma.swimLead.findFirst).mockResolvedValue({
      id: "old",
      status: "incomplete",
      notes: null,
    } as any);
    await POST(request(step1));
    expect(prisma.swimLead.update).toHaveBeenCalledTimes(1);
    expect(prisma.swimLead.create).not.toHaveBeenCalled();
  });

  it("leaves a lead the team already has untouched, with the same answer", async () => {
    vi.mocked(prisma.swimLead.findFirst).mockResolvedValue({ id: "old", status: "called" } as any);
    const res = await POST(request(step1));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ success: true });
    expect(prisma.swimLead.update).not.toHaveBeenCalled();
    expect(prisma.swimLead.create).not.toHaveBeenCalled();
  });

  it("turns the incomplete lead into the pending one on final submit", async () => {
    vi.mocked(prisma.swimLead.findFirst).mockResolvedValue({
      id: "old",
      status: "incomplete",
      notes: null,
    } as any);
    const res = await submitInscription(request({ ...step1, memberType: "new", formule: "G10" }));
    expect(res.status).toBe(201);
    expect(prisma.swimLead.create).not.toHaveBeenCalled();
    const call = vi.mocked(prisma.swimLead.update).mock.calls[0][0];
    expect(call.where).toEqual({ id: "old" });
    expect(call.data).toMatchObject({ status: "pending", formula: "G10" });
  });

  it("still creates a lead on final submit when step 1 was never saved", async () => {
    await submitInscription(request({ ...step1, memberType: "new" }));
    expect(prisma.swimLead.create).toHaveBeenCalledTimes(1);
    expect(prisma.swimLead.update).not.toHaveBeenCalled();
  });
});
