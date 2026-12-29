import { isSqlite, prisma } from "@/lib/prisma";
import { getClientBalance } from "@/lib/balance";
import { getStoredCallRecords } from "@/lib/swim-calls-server";
import { decodeMemberGroupIds, getMemberPaymentSituation } from "@/lib/swim-groups";
import { getKidsPhysicalProfile } from "@/lib/swim-kids-physical-server";
import { parseSwimLeadNotes } from "@/lib/swim-lead-details";
import { parsePerksFromNotes } from "@/lib/swim-perks";
import { getEffectiveMemberPaymentStatus, getEffectiveSubscriptionEnd } from "@/lib/swim-subscription";
import { TABLES, ToolInputError } from "./tables";

export const PERSON_KINDS = ["swimmer", "client", "lead"] as const;
export type PersonKind = (typeof PERSON_KINDS)[number];

const RECENT = 20;
const listed = (table: string) => Object.fromEntries(TABLES[table].fields.map((f) => [f, true]));

// Written before the record is read, and not caught: a lookup that cannot be logged does not happen.
const logLookup = (app: string, action: string, target: string) =>
  prisma.auditLog.create({ data: { action, target, details: `App: ${app}` } });

export async function findPerson(app: string, kind: PersonKind, search: string) {
  const text = search.trim();
  if (text.length < 2) throw new ToolInputError("Give at least 2 characters.");
  await logLookup(app, "MCP_FIND_PERSON", `${kind}: ${text}`);

  const contains = { contains: text, ...(isSqlite ? {} : { mode: "insensitive" }) } as { contains: string };
  const where = { OR: [{ fullName: contains }, { phone: { contains: text } }] };
  const page = { where, orderBy: { fullName: "asc" as const }, take: RECENT };
  const base = { id: true, fullName: true, createdAt: true };

  if (kind === "swimmer") {
    return prisma.swimMember.findMany({
      ...page,
      where: { OR: [...where.OR, { swimId: contains }] },
      select: { ...base, swimId: true, category: true, level: true },
    });
  }
  if (kind === "client") return prisma.client.findMany({ ...page, select: { ...base, customerSegment: true, archived: true } });
  return prisma.swimLead.findMany({ ...page, select: { ...base, category: true, status: true } });
}

async function callFollowup(id: string) {
  const record = (await getStoredCallRecords())[id];
  if (!record) return null;
  const { status, reinscriptionIntent, callbackDate, callHistory } = record;
  return {
    status,
    reinscriptionIntent,
    callbackDate: callbackDate ?? null,
    calls: (callHistory ?? []).slice(0, RECENT).map(({ callerName, outcome, observation, calledAt }) => ({ callerName, outcome, observation, calledAt })),
  };
}

async function openSwimmer(id: string) {
  const member = await prisma.swimMember.findFirst({
    where: { OR: [{ id }, { swimId: id }] },
    include: {
      group: { select: { id: true, active: true } },
      card: { select: { id: true } },
      payments: { orderBy: { paidAt: "desc" }, select: { id: true, amount: true, method: true, paidAt: true, notes: true } },
      attendances: {
        orderBy: { markedAt: "desc" },
        take: RECENT,
        select: { status: true, isGuest: true, session: { select: { sessionDate: true, startTime: true, group: { select: { name: true } } } } },
      },
    },
  });
  if (!member) return null;

  const groupIds = decodeMemberGroupIds(member.notes, member.groupId);
  const [groups, followup, physical] = await Promise.all([
    prisma.swimGroup.findMany({ where: { id: { in: groupIds } }, select: { id: true, name: true, level: true, schedule: true, coachName: true, active: true } }),
    callFollowup(member.id),
    getKidsPhysicalProfile(member.id),
  ]);
  const subscriptionEnd = getEffectiveSubscriptionEnd(member);
  const money = getMemberPaymentSituation(member);
  const record = member as unknown as Record<string, unknown>;

  return {
    ...Object.fromEntries(TABLES.swimMember.fields.map((f) => [f, record[f]])),
    phone: member.phone,
    email: member.email,
    notes: member.notes,
    rejectionReason: member.rejectionReason,
    coachMessage: member.coachMessage,
    groups,
    money: {
      priceDA: money.effectivePriceDA,
      paidThisTermDA: money.totalPaid,
      owedDA: money.debt,
      status: getEffectiveMemberPaymentStatus({ ...member, subscriptionEnd }).effectiveStatus,
      subscriptionEnd,
    },
    payments: member.payments,
    recentAttendance: member.attendances,
    hasCard: Boolean(member.card),
    perks: parsePerksFromNotes(member.notes, member),
    followup,
    // Which assessments exist, never the child's measurements.
    physicalAssessments: physical.assessments.map(({ id, assessedAt, publishedToPortal }) => ({ id, assessedAt, publishedToPortal })),
  };
}

async function openClient(id: string) {
  const client = await prisma.client.findUnique({
    where: { id },
    select: {
      ...listed("client"),
      phone: true,
      email: true,
      notes: true,
      organization: { select: { id: true, name: true } },
      ledgerEntries: { orderBy: { createdAt: "desc" }, take: RECENT, select: { ...listed("ledgerEntry"), reason: true } },
      redemptions: { orderBy: { redeemedAt: "desc" }, take: RECENT, select: { creditsUsed: true, redeemedAt: true, activity: { select: { name: true } } } },
      invoices: { orderBy: { createdAt: "desc" }, take: RECENT, select: { ...listed("invoice"), items: true } },
    },
  });
  return client && { ...client, creditBalance: await getClientBalance(id) };
}

async function openLead(id: string) {
  const lead = await prisma.swimLead.findUnique({
    where: { id },
    select: { ...listed("swimLead"), phone: true, email: true, notes: true },
  });
  if (!lead) return null;
  const { notes, ...rest } = lead;
  const details = parseSwimLeadNotes(notes);
  details.equipment.size = null; // a body size, often a child's
  return { ...rest, details, followup: await callFollowup(id) };
}

export async function openPerson(app: string, kind: PersonKind, id: string) {
  await logLookup(app, "MCP_OPEN_PERSON", `${kind}: ${id}`);
  const person = await (kind === "swimmer" ? openSwimmer : kind === "client" ? openClient : openLead)(id);
  if (!person) throw new ToolInputError(`No ${kind} has the id "${id}". Use find_person first.`);
  return person;
}
