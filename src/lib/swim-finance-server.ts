import { z } from "zod";
import { prisma } from "@/lib/prisma";
import {
  DEFAULT_FINANCE_GOALS,
  DEFAULT_FINANCE_LEDGER_STATE,
  type SwimFinanceLedgerState,
} from "@/lib/swim-finance";

export const FINANCE_LEDGER_SETTING_KEY = "swim_finance_ledger_v1";
const BORDEREAUX_SETTING_KEY = "swim_pool_bordereaux";

export const coachSalaryConfigSchema = z.object({
  coachId: z.string(),
  coachName: z.string(),
  mode: z.enum(["fixed_monthly", "per_group", "per_session", "revenue_share"]),
  fixedMonthlyDA: z.number().min(0).default(0),
  perGroupDA: z.number().min(0).default(0),
  perSessionDA: z.number().min(0).default(0),
  revenueSharePct: z.number().min(0).max(100).default(0),
  bonusDA: z.number().min(0).default(0),
  deductionDA: z.number().min(0).default(0),
  isPaid: z.boolean().default(false),
  notes: z.string().optional(),
});

const VALID_COACH_MODES = ["fixed_monthly", "per_group", "per_session", "revenue_share"];

// Older saves may hold removed modes (auto_aqa, manual) and removed fields. Convert them to a
// plain fixed_monthly entry so the whole ledger still validates when saved again.
function normalizeLegacyCoachSalaries(raw: unknown): SwimFinanceLedgerState["coachSalaries"] {
  if (!raw || typeof raw !== "object") return {};
  const out: SwimFinanceLedgerState["coachSalaries"] = {};
  for (const [key, value] of Object.entries(raw as Record<string, Record<string, unknown>>)) {
    if (!value || typeof value !== "object") continue;
    const mode = VALID_COACH_MODES.includes(String(value.mode)) ? value.mode : "fixed_monthly";
    const parsed = coachSalaryConfigSchema.safeParse({ ...value, mode });
    if (parsed.success) out[key] = parsed.data;
  }
  return out;
}

// Throws when the stored ledger cannot be read: an empty one must never stand in for it.
export async function loadFinanceLedger(): Promise<{ ledger: SwimFinanceLedgerState; version: string | null }> {
    const setting = await prisma.platformSetting.findUnique({
      where: { key: FINANCE_LEDGER_SETTING_KEY },
    });
    const version = setting?.updatedAt?.toISOString() ?? null;
    if (!setting?.value) return { ledger: { ...DEFAULT_FINANCE_LEDGER_STATE }, version };

    const parsed = JSON.parse(setting.value);
    return {
      version,
      ledger: {
        ...DEFAULT_FINANCE_LEDGER_STATE,
        ...parsed,
        goals: {
          ...DEFAULT_FINANCE_GOALS,
          ...(parsed.goals || {}),
        },
        coachSalaries: normalizeLegacyCoachSalaries(parsed.coachSalaries),
        customExpenses: Array.isArray(parsed.customExpenses) ? parsed.customExpenses : [],
        snapshots: Array.isArray(parsed.snapshots) ? parsed.snapshots : [],
      },
    };
}

/** Everything the finance page calculates from. The MCP finance report reads the same data. */
export async function loadFinanceData(includeMembers: boolean) {
  const [{ ledger, version: ledgerVersion }, bordereauxSetting, coaches, invoices, equipmentSales, sessionExpenses, rawMembers, rawGroups] =
    await Promise.all([
      loadFinanceLedger(),
      prisma.platformSetting.findUnique({ where: { key: BORDEREAUX_SETTING_KEY } }),
      prisma.coach.findMany({
        where: { active: true },
        orderBy: { name: "asc" },
        select: {
          id: true,
          name: true,
          defaultPayRate: true,
          commissionRate: true,
          active: true,
        },
      }),
      // Paid invoices, by the day they were paid. The category says Events or Store.
      prisma.invoice.findMany({
        where: { status: "paid", paidAt: { not: null } },
        select: { id: true, amount: true, paidAt: true, category: true, notes: true },
      }),
      prisma.swimEquipmentSale.findMany({
        orderBy: { soldAt: "desc" },
        select: {
          id: true,
          article: true,
          sellPrice: true,
          costPrice: true,
          quantity: true,
          soldAt: true,
          notes: true,
        },
      }),
      // Events costs recorded on sessions, dated by the session.
      prisma.sessionExpense.findMany({
        select: {
          id: true,
          amount: true,
          activityExpense: { select: { name: true } },
          session: { select: { sessionDate: true, activity: { select: { name: true } } } },
        },
      }),
      includeMembers
        ? prisma.swimMember.findMany({
            orderBy: { createdAt: "desc" },
            include: {
              group: {
                select: {
                  id: true,
                  name: true,
                  coachName: true,
                  schedule: true,
                  category: true,
                  active: true,
                },
              },
              payments: {
                orderBy: { paidAt: "desc" },
                select: {
                  id: true,
                  amount: true,
                  method: true,
                  paidAt: true,
                  notes: true, // month tags used to place Starter payments
                },
              },
            },
          })
        : Promise.resolve(undefined),
      includeMembers
        ? prisma.swimGroup.findMany({
            orderBy: { createdAt: "desc" },
          })
        : Promise.resolve(undefined),
    ]);

  let bordereaux: unknown[] = [];
  if (bordereauxSetting?.value) {
    try {
      const parsed = JSON.parse(bordereauxSetting.value);
      if (Array.isArray(parsed)) bordereaux = parsed;
    } catch {
      // ignore
    }
  }

  return {
    ledger,
    ledgerVersion,
    bordereaux,
    coaches,
    equipmentSales,
    invoices: invoices.map((i) => ({
      id: i.id,
      amount: i.amount,
      paidAt: i.paidAt?.toISOString() ?? null,
      category: i.category,
      // Only sale notes are needed (payment method); other notes can hold customer names.
      notes: i.category === "sale" ? i.notes : null,
    })),
    sessionExpenses: sessionExpenses.map((e) => ({
      id: e.id,
      amount: e.amount,
      label: `${e.session.activity.name} - ${e.activityExpense.name}`,
      date: e.session.sessionDate.toISOString(),
    })),
    ...(rawMembers ? { members: rawMembers } : {}),
    ...(rawGroups ? { groups: rawGroups } : {}),
  };
}
