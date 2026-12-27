/* eslint-disable @typescript-eslint/no-explicit-any */
import { createHash } from "crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { db } = vi.hoisted(() => {
  const model = () => ({
    findMany: vi.fn(), findUnique: vi.fn(), findFirst: vi.fn(), count: vi.fn(), groupBy: vi.fn(), aggregate: vi.fn(),
    create: vi.fn(), update: vi.fn(), updateMany: vi.fn(), upsert: vi.fn(), delete: vi.fn(), deleteMany: vi.fn(),
  });
  const models: Record<string, ReturnType<typeof model>> = {};
  return { db: new Proxy(models, { get: (all, name: string) => (all[name] ??= model()) }) as any };
});
vi.mock("@/lib/prisma", () => ({ prisma: db, isSqlite: true }));

import { Prisma } from "@prisma/client";
import { POST } from "@/app/api/mcp/route";
import { mcpClientFor } from "./auth";
import { MAX_ROWS, runQuery, TABLES } from "./tables";

const KEY = "k".repeat(43);
const sha = (key: string) => createHash("sha256").update(key).digest("hex");

const rpc = (method: string, params: object = {}, key: string | null = KEY) =>
  POST(
    new Request("http://localhost/api/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        ...(key ? { Authorization: `Bearer ${key}` } : {}),
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    })
  );
const call = async (name: string, args: object = {}) => {
  const { result } = await (await rpc("tools/call", { name, arguments: args })).json();
  return { isError: Boolean(result.isError), text: result.content[0].text as string };
};
const WRITES = ["create", "update", "updateMany", "upsert", "delete", "deleteMany"];
const written = () =>
  Object.keys(Prisma.ModelName).flatMap((name) => {
    const model = name[0].toLowerCase() + name.slice(1);
    return WRITES.filter((w) => db[model][w].mock.calls.length).map((w) => `${model}.${w}`);
  });

beforeEach(() => {
  vi.resetAllMocks();
  process.env.MCP_KEY_HASHES = `claude-code:${sha(KEY)},antigravity:${sha("a".repeat(43))}`;
  db.platformSetting.findUnique.mockResolvedValue({ value: "true" });
});

describe("MCP keys", () => {
  it("names the app of a valid key and refuses everything else", () => {
    expect(mcpClientFor(`Bearer ${KEY}`)).toBe("claude-code");
    expect(mcpClientFor(`Bearer ${"a".repeat(43)}`)).toBe("antigravity");
    for (const bad of [null, "", KEY, "Bearer ", `Bearer ${"x".repeat(43)}`, `Bearer ${sha(KEY)}`]) expect(mcpClientFor(bad)).toBeNull();
  });

  it("refuses every key when none is configured", () => {
    for (const value of ["", "claude-code:", "claude-code", `:${sha(KEY)}`]) {
      process.env.MCP_KEY_HASHES = value;
      expect(mcpClientFor(`Bearer ${KEY}`)).toBeNull();
    }
    delete process.env.MCP_KEY_HASHES;
    expect(mcpClientFor(`Bearer ${KEY}`)).toBeNull();
  });

  it("stops at the door without a key, or when the switch is off or unreadable", async () => {
    expect((await rpc("tools/list", {}, null)).status).toBe(401);
    expect(db.platformSetting.findUnique).not.toHaveBeenCalled();
    db.platformSetting.findUnique.mockResolvedValue(null);
    expect((await rpc("tools/list")).status).toBe(403);
    db.platformSetting.findUnique.mockRejectedValue(new Error("db down"));
    expect((await rpc("tools/list")).status).toBe(403);
  });
});

describe("what an AI app can read", () => {
  it("lists only real fields, and none that is personal or secret", () => {
    for (const [table, { fields }] of Object.entries(TABLES)) {
      const model = Prisma.dmmf.datamodel.models.find((m) => m.name.toLowerCase() === table.toLowerCase());
      expect(model, table).toBeDefined();
      for (const name of fields) {
        expect(model!.fields.find((f) => f.name === name)?.kind, `${table}.${name}`).toBe("scalar");
        expect(name).not.toMatch(/hash|token|secret|password|apikey|phone|email|note|birth|photo|ip$|cardcode|confirmation|details|payload/i);
      }
    }
    for (const hidden of ["adminUser", "organizationUser", "platformSetting", "coachAccount", "memberAccount", "memberInvite", "chatMessage", "auditLog", "card", "swimCard", "swimTechReview"]) {
      expect(TABLES).not.toHaveProperty(hidden);
    }
  });

  it("refuses to show, filter, sort, group or sum a hidden field", async () => {
    for (const args of [
      { fields: ["phone"] },
      { where: [{ field: "phone", op: "contains", value: "0" }] },
      { orderBy: { field: "phone", direction: "asc" } },
      { groupBy: ["phone"] },
      { sum: ["phone"] },
      { where: [{ field: "card", op: "eq", value: "x" }] },
    ]) {
      const { isError, text } = await call("erp_query", { table: "swimMember", ...args });
      expect(isError, JSON.stringify(args)).toBe(true);
      expect(text).toContain("no readable field");
    }
    expect(db.swimMember.findMany).not.toHaveBeenCalled();
  });

  it("caps the rows and always names the fields it wants", async () => {
    db.swimPayment.count.mockResolvedValue(900);
    db.swimPayment.findMany.mockResolvedValue([{ id: "p1" }]);
    expect((await call("erp_query", { table: "swimPayment", limit: MAX_ROWS + 1 })).isError).toBe(true);
    const { text } = await call("erp_query", { table: "swimPayment" });
    expect(JSON.parse(text)).toMatchObject({ total: 900, returned: 1 });
    const args = db.swimPayment.findMany.mock.calls[0][0];
    expect(args.take).toBe(50);
    expect(Object.keys(args.select)).toEqual(TABLES.swimPayment.fields);
  });

  it("turns text values into the field's type and explains the ones that do not fit", async () => {
    db.swimPayment.aggregate.mockResolvedValue({ _count: { _all: 2 }, _sum: { amount: 5 } });
    const where = [
      { field: "paidAt", op: "gte" as const, value: "2026-10-01" },
      { field: "amount", op: "gt" as const, value: "-3" },
    ];
    expect(await runQuery({ table: "swimPayment", where, sum: ["amount"] })).toEqual({ count: 2, sum: { amount: 5 } });
    expect(db.swimPayment.aggregate.mock.calls[0][0].where.AND).toEqual([
      { paidAt: { gte: new Date("2026-10-01") } },
      { amount: { gt: -3 } },
    ]);
    for (const [table, field, value] of [["swimPayment", "paidAt", "soon"], ["swimPayment", "amount", "1.5"], ["swimPayment", "amount", ""], ["swimGroup", "active", "yes"]]) {
      await expect(runQuery({ table, where: [{ field, op: "eq", value }] })).rejects.toThrow("does not fit");
    }
  });

  it("keeps a lead's birth date and body size, and the text of other proposals, to itself", async () => {
    db.swimLead.findUnique.mockResolvedValue({ id: "l1", notes: '[AQA_META_START]{"equipment":{"size":"8Y-SIZE"},"demographics":{"city":"Miliana"}}[AQA_META_END]' });
    const lead = await call("open_person", { kind: "lead", id: "l1" });
    expect(lead.text).toContain("Miliana");
    expect(lead.text).not.toContain("8Y-SIZE");
    expect(db.swimLead.findUnique.mock.calls[0][0].select).not.toHaveProperty("birthDate");
    db.aiActionQueue.findMany.mockResolvedValue([
      { id: "q1", reasoning: "Call 0550000001", proposedPayload: '{"to":"a@b.dz"}' },
      { id: "q2", reasoning: "[claude-code] Asked to move", proposedPayload: '{"summary":"Move"}' },
    ]);
    const { text } = await call("list_proposals");
    expect(text).not.toMatch(/0550000001|a@b\.dz/);
    expect(text).toContain("Asked to move");
  });

  it("hides internal errors", async () => {
    db.client.count.mockRejectedValue(new Error("connect postgres://user:pw@host"));
    db.client.findMany.mockResolvedValue([]);
    const { isError, text } = await call("erp_query", { table: "client" });
    expect(isError).toBe(true);
    expect(text).not.toContain("postgres");
  });

  it("does not open a record it could not log", async () => {
    db.auditLog.create.mockRejectedValue(new Error("full"));
    expect((await call("open_person", { kind: "client", id: "c1" })).isError).toBe(true);
    expect(db.client.findUnique).not.toHaveBeenCalled();
  });
});

describe("what an AI app can change", () => {
  const reason = "Called twice this week, wants to start in January.";

  it("only queues a pending proposal", async () => {
    db.swimLead.findUnique.mockResolvedValue({ fullName: "Test Lead", status: "pending" });
    db.aiActionQueue.findFirst.mockResolvedValue(null);
    db.aiActionQueue.count.mockResolvedValue(0);
    db.aiActionQueue.create.mockResolvedValue({ id: "q1" });
    const { isError, text } = await call("propose_lead_status", { leadId: "l1", status: "called", reason });
    expect(isError, text).toBe(false);
    expect(written().sort()).toEqual(["aiActionQueue.create", "auditLog.create"]);
    const { data } = db.aiActionQueue.create.mock.calls[0][0];
    expect(data).toMatchObject({ status: "pending", actionType: "UPDATE_LEAD_STATUS", reasoning: `[claude-code] ${reason}` });
    expect(JSON.parse(data.proposedPayload)).toMatchObject({ leadId: "l1", status: "called", fromStatus: "pending" });
  });

  it("refuses a repeat, a full queue, and a status that creates a swimmer", async () => {
    db.swimLead.findUnique.mockResolvedValue({ fullName: "Test Lead", status: "pending" });
    db.aiActionQueue.count.mockResolvedValue(0);
    db.aiActionQueue.findFirst.mockResolvedValue({ id: "q0" });
    expect((await call("propose_lead_status", { leadId: "l1", status: "called", reason })).text).toContain("already waiting");
    db.aiActionQueue.findFirst.mockResolvedValue(null);
    db.aiActionQueue.count.mockResolvedValue(50);
    expect((await call("propose_lead_status", { leadId: "l1", status: "called", reason })).isError).toBe(true);
    expect((await call("propose_lead_status", { leadId: "l1", status: "confirmed", reason })).isError).toBe(true);
    expect((await call("propose_credits", { clientId: "c1", credits: -5, description: "gift", reason })).isError).toBe(true);
    expect(written()).toEqual([]);
  });

  it("offers no tool that approves, deletes or writes directly", async () => {
    const { result } = await (await rpc("tools/list")).json();
    const names = result.tools.map((t: any) => t.name);
    expect(names).toHaveLength(12);
    const changing = result.tools.filter((t: any) => !t.annotations.readOnlyHint).map((t: any) => t.name);
    expect(changing).toEqual(["propose_credits", "propose_client_segment", "propose_lead_status", "propose_group_move"]);
    // Gemini, used by Antigravity, is strict about schemas: no mixed types.
    expect(JSON.stringify(result.tools)).not.toMatch(/"anyOf"|"oneOf"|"type":\[/);
  });
});
