import { Prisma } from "@prisma/client";
import { z } from "zod";
import { isSqlite, prisma } from "@/lib/prisma";

/**
 * What an AI app may list. Only the fields named here can be read, filtered or sorted, so a new column
 * stays hidden until someone adds it. Phone, email and notes are left out on purpose: they are only
 * shown when one person's record is opened (people.ts), which is logged.
 */
export const TABLES: Record<string, { about: string; fields: string[] }> = {
  swimMember: {
    about: "Sports Academy swimmers. A swimmer in several groups has only the first one in groupId: use swim_groups for real group sizes.",
    fields: ["id", "swimId", "fullName", "category", "level", "groupId", "formula", "duration", "priceDA", "paymentStatus", "groupStatus", "dateOfStart", "subscriptionStart", "subscriptionEnd", "createdAt", "updatedAt"],
  },
  swimGroup: {
    about: "Swim groups with their schedule and capacity.",
    fields: ["id", "name", "category", "level", "coachName", "schedule", "capacity", "active", "createdAt"],
  },
  swimPayment: {
    about: "Money received from swimmers, in DA, by the day it was paid.",
    fields: ["id", "memberId", "amount", "method", "paidAt", "createdAt"],
  },
  swimLead: {
    about: "Swim inscription requests from the public site. status: incomplete, pending, called, confirmed (became a member), rejected.",
    fields: ["id", "fullName", "category", "level", "frequency", "formula", "duration", "preferredDays", "status", "marketingConsent", "utmSource", "utmMedium", "utmCampaign", "createdAt", "updatedAt"],
  },
  swimSession: {
    about: "Planned and held swim sessions. status: scheduled, held, cancelled.",
    fields: ["id", "groupId", "sessionDate", "startTime", "location", "status", "cancelReason", "plannedCoachId", "actualCoachId", "closedAt"],
  },
  swimAttendance: {
    about: "One row per swimmer and session. status: present, absent, late, excused.",
    fields: ["id", "sessionId", "memberId", "status", "method", "isGuest", "markedAt"],
  },
  swimGroupStaff: {
    about: "Which coach leads or assists which swim group. endsOn empty means current.",
    fields: ["id", "groupId", "coachId", "role", "startsOn", "endsOn"],
  },
  swimCoachAbsence: {
    about: "Coach absences and their approval.",
    fields: ["id", "coachId", "startsAt", "endsAt", "status", "createdAt"],
  },
  swimReplacement: {
    about: "Substitute coaches for swim sessions.",
    fields: ["id", "sessionId", "absenceId", "originalCoachId", "substituteCoachId", "status", "createdAt"],
  },
  swimMemberRequest: {
    about: "Members app: payments the member says it made, and longer plans it asks for. kind: payment, upgrade. Not money received until staff record it.",
    fields: ["id", "memberId", "kind", "method", "amountDA", "targetDuration", "status", "decidedAt", "createdAt"],
  },
  swimGroupChangeRequest: {
    about: "Requests from the members app to move to a group or add one. kind: move, add.",
    fields: ["id", "memberId", "kind", "fromGroupId", "toGroupId", "status", "decidedAt", "createdAt"],
  },
  swimApneaPack: {
    about: "Apnea session packs bought by members.",
    fields: ["id", "memberId", "sessionsTotal", "extraSessions", "withFins", "priceDA", "startedAt"],
  },
  swimApneaRecord: {
    about: "Apnea performances. kind static: seconds. kind dynamic: meters.",
    fields: ["id", "memberId", "kind", "value", "recordedAt"],
  },
  swimApneaPresence: {
    about: "Apnea attendance, one row per swimmer and day.",
    fields: ["id", "memberId", "sessionDate", "status", "markedAt"],
  },
  swimNewsPost: {
    about: "Posts of the AQA feed, seen by every group and coach in the apps. status: draft, published, archived. audience: all; older posts may name one category or group in audienceValue and are not in the feed. authorCoachId is set when a coach wrote it.",
    fields: ["id", "title", "body", "titleAr", "bodyAr", "imageUrl", "audience", "audienceValue", "status", "pinned", "publishedAt", "notifiedAt", "authorCoachId", "createdAt", "updatedAt"],
  },
  swimEquipmentSale: {
    about: "Swim gear sales, raw rows. Reserved, unpaid and canceled orders are in here too, so never add these up as income: use finance_report.",
    fields: ["id", "article", "clientName", "sellPrice", "costPrice", "quantity", "soldAt"],
  },
  swimEquipmentArticle: {
    about: "Swim gear catalogue with default prices.",
    fields: ["id", "name", "code", "defaultSellPrice", "defaultCostPrice", "active"],
  },
  client: {
    about: "Events card clients. Their credit balance is the sum of delta in ledgerEntry.",
    fields: ["id", "fullName", "customerSegment", "leadSource", "totalSpent", "lastActivityDate", "favoriteActivity", "organizationId", "departmentId", "archived", "createdAt"],
  },
  ledgerEntry: {
    about: "Every credit movement of Events clients. Credits are activities, not DA. Balance = sum of delta.",
    fields: ["id", "clientId", "packageId", "redemptionId", "delta", "type", "createdAt"],
  },
  redemption: {
    about: "Credits used by a client on an activity.",
    fields: ["id", "clientId", "activityId", "sessionId", "creditsUsed", "redeemedAt"],
  },
  invoice: {
    about: "Invoices in DA for Events and till sales. Swim payments are not here. Category not_paid_flag is a marker, not money, and card-paid sales bring no new cash: use finance_report for income.",
    fields: ["id", "clientId", "organizationId", "invoiceCode", "amount", "status", "category", "paidAt", "dueDate", "taxRate", "createdAt"],
  },
  package: {
    about: "Credit packages for sale.",
    fields: ["id", "name", "creditAmount", "bonusCredits", "totalCredits", "price", "active", "createdAt"],
  },
  activity: {
    about: "Events activities and their cost in credits.",
    fields: ["id", "name", "creditCost", "places", "duration", "active", "eventType", "clubId", "createdAt"],
  },
  activitySession: {
    about: "Dated sessions of an Events activity.",
    fields: ["id", "activityId", "sessionDate", "location", "capacity", "maxCapacity", "active", "clubId", "coachId", "coachPayOverride", "createdAt"],
  },
  activityExpense: {
    about: "Cost items defined for an activity, in DA.",
    fields: ["id", "activityId", "name", "amount", "createdAt"],
  },
  sessionExpense: {
    about: "Costs recorded on an Events session, in DA.",
    fields: ["id", "sessionId", "activityExpenseId", "quantity", "amount", "createdAt"],
  },
  sessionWaitlist: {
    about: "Clients waiting for a place in an Events session.",
    fields: ["id", "sessionId", "clientId", "status", "createdAt"],
  },
  organization: {
    about: "Companies with corporate cards.",
    fields: ["id", "name", "creditRate", "sharedCreditPool", "useSharedPool", "defaultPaymentTermDays", "discountTier", "createdAt"],
  },
  contract: {
    about: "Contracts with companies.",
    fields: ["id", "organizationId", "startDate", "endDate", "creditRate", "discountTier", "autoRenew", "expiryPolicy", "status"],
  },
  department: {
    about: "Departments inside a company.",
    fields: ["id", "organizationId", "name", "budgetCap"],
  },
  coach: {
    about: "Coaches. Pay rates here are settings: real coach cost is in finance_report.",
    fields: ["id", "name", "specialties", "defaultPayRate", "commissionRate", "active", "createdAt"],
  },
  equipmentAsset: {
    about: "Equipment AQA owns, with purchase price and maintenance cost in DA.",
    fields: ["id", "name", "category", "purchasePrice", "purchaseDate", "usefulLifeMonths", "maintenanceCost", "status"],
  },
  equipmentUsage: {
    about: "When equipment was used.",
    fields: ["id", "equipmentAssetId", "sessionId", "loggedAt"],
  },
  product: {
    about: "Till products.",
    fields: ["id", "name", "price", "active", "advertised", "createdAt"],
  },
  cardDemand: {
    about: "Requests from the public to buy an Events card. status: pending, accepted, rejected.",
    fields: ["id", "name", "creditType", "packageId", "amount", "price", "status", "utmSource", "utmMedium", "utmCampaign", "createdAt"],
  },
  activityProposal: {
    about: "Activity ideas typed by the public. status: pending, reviewed, archived.",
    fields: ["id", "title", "description", "userName", "status", "createdAt"],
  },
  campaignPromo: {
    about: "Promo codes and how often they were used.",
    fields: ["id", "code", "discountType", "discountValue", "maxUses", "usesCount", "validFrom", "validUntil", "active"],
  },
  club: {
    about: "Partner clubs that check clients in.",
    fields: ["id", "name", "isActive", "createdAt"],
  },
  checkIn: {
    about: "Card scans at clubs.",
    fields: ["id", "clientId", "activityId", "sessionId", "clubId", "status", "scannedAt"],
  },
};

const TABLE_NAMES = Object.keys(TABLES) as [string, ...string[]];
export const MAX_ROWS = 200;

/** A mistake the AI app can correct. Its message is safe to send back. */
export class ToolInputError extends Error {}

export const queryShape = {
  table: z.enum(TABLE_NAMES),
  where: z
    .array(
      z.object({
        field: z.string(),
        op: z.enum(["eq", "ne", "gt", "gte", "lt", "lte", "in", "contains", "isNull"]),
        // Plain text for every type: some AI apps reject schemas with mixed types.
        value: z.string().optional().describe("Text, number, true or false, or a date (2026-10-01 or a full ISO time, UTC). For isNull: true or false."),
        values: z.array(z.string()).max(500).optional().describe("Only for in."),
      })
    )
    .max(20)
    .optional()
    .describe("All conditions must hold."),
  fields: z.array(z.string()).optional().describe("Leave out for every readable field."),
  orderBy: z.object({ field: z.string(), direction: z.enum(["asc", "desc"]) }).optional(),
  limit: z.number().int().min(1).max(MAX_ROWS).optional().describe("Default 50."),
  offset: z.number().int().min(0).optional(),
  groupBy: z.array(z.string()).max(3).optional().describe("Count rows per value of these fields instead of listing them."),
  sum: z.array(z.string()).max(5).optional().describe("Number fields to add up, over all matching rows or per group."),
};

type QueryInput = z.infer<z.ZodObject<typeof queryShape>>;

export function fieldInfo(table: string, name: string): Prisma.DMMF.Field {
  const known = TABLES[table].fields;
  if (!known.includes(name)) {
    throw new ToolInputError(`${table} has no readable field "${name}". Readable fields: ${known.join(", ")}.`);
  }
  const model = Prisma.dmmf.datamodel.models.find((m) => m.name.toLowerCase() === table.toLowerCase());
  return model!.fields.find((f) => f.name === name)!;
}

function coerce(field: Prisma.DMMF.Field, value: string) {
  const parsed =
    field.type === "DateTime" ? new Date(value)
    : field.type === "Int" ? (/^-?\d+$/.test(value) ? Number(value) : NaN)
    : field.type === "Float" ? (value.trim() ? Number(value) : NaN)
    : field.type === "Boolean" ? (value === "true" || value === "false" ? value === "true" : NaN)
    : value;
  if (typeof parsed !== "string" && Number.isNaN(Number(parsed))) {
    throw new ToolInputError(`${field.name} is a ${field.type}: "${value}" does not fit.`);
  }
  return parsed;
}

const OPERATORS = { eq: "equals", ne: "not", gt: "gt", gte: "gte", lt: "lt", lte: "lte" } as const;

function condition(table: string, { field: name, op, value, values }: NonNullable<QueryInput["where"]>[number]) {
  const field = fieldInfo(table, name);
  if (op === "in") {
    if (!values) throw new ToolInputError("in needs values, a list.");
    return { [name]: { in: values.map((v) => coerce(field, v)) } };
  }
  if (value === undefined) throw new ToolInputError(`${op} needs a value.`);
  if (op === "isNull") {
    if (field.isRequired) throw new ToolInputError(`${name} is never empty.`);
    if (value !== "true" && value !== "false") throw new ToolInputError("isNull needs true or false.");
    return { [name]: value === "true" ? null : { not: null } };
  }
  if (op === "contains") {
    if (field.type !== "String") throw new ToolInputError(`contains only works on text, ${name} is a ${field.type}.`);
    return { [name]: { contains: value, ...(isSqlite ? {} : { mode: "insensitive" }) } };
  }
  if (field.type === "Boolean" && op !== "eq" && op !== "ne") throw new ToolInputError(`${name} only takes eq or ne.`);
  return { [name]: { [OPERATORS[op]]: coerce(field, value) } };
}

type Row = Record<string, unknown>;
interface Delegate {
  findMany(args: object): Promise<Row[]>;
  count(args: object): Promise<number>;
  groupBy(args: object): Promise<Row[]>;
  aggregate(args: object): Promise<Row>;
}

export async function runQuery(input: QueryInput) {
  const { table, groupBy = [], sum = [] } = input;
  const delegate = (prisma as unknown as Record<string, Delegate>)[table];
  const where = { AND: (input.where ?? []).map((c) => condition(table, c)) };
  const take = input.limit ?? 50;
  const skip = input.offset ?? 0;

  for (const name of sum) {
    if (!["Int", "Float"].includes(fieldInfo(table, name).type)) throw new ToolInputError(`${name} is not a number.`);
  }
  const totals = { _count: { _all: true }, ...(sum.length ? { _sum: Object.fromEntries(sum.map((f) => [f, true])) } : {}) };

  if (groupBy.length) {
    groupBy.forEach((name) => fieldInfo(table, name));
    if (input.orderBy || input.fields) throw new ToolInputError("orderBy and fields do not apply with groupBy.");
    // One more than asked, to know whether groups were left out.
    const groups = await delegate.groupBy({ by: groupBy, where, ...totals, orderBy: groupBy.map((f) => ({ [f]: "asc" })), take: take + 1, skip });
    return {
      moreGroups: groups.length > take,
      groups: groups.slice(0, take).map(({ _count, _sum, ...keys }) => ({
        ...keys,
        count: (_count as { _all: number })._all,
        ...(_sum ? { sum: _sum } : {}),
      })),
    };
  }
  if (sum.length) {
    const result = await delegate.aggregate({ where, ...totals });
    return { count: (result._count as { _all: number })._all, sum: result._sum };
  }

  const names = input.fields?.length ? input.fields : TABLES[table].fields;
  names.forEach((name) => fieldInfo(table, name));
  if (input.orderBy) fieldInfo(table, input.orderBy.field);
  const [total, rows] = await Promise.all([
    delegate.count({ where }),
    delegate.findMany({
      where,
      select: Object.fromEntries(names.map((f) => [f, true])),
      // The id keeps pages stable when many rows share the same value.
      orderBy: [...(input.orderBy ? [{ [input.orderBy.field]: input.orderBy.direction }] : []), { id: "asc" }],
      take,
      skip,
    }),
  ]);
  return { total, offset: skip, returned: rows.length, rows };
}
