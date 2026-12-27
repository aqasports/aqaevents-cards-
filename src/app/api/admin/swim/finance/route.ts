import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminSession } from "@/lib/api-auth";
import { logger } from "@/lib/logger";
import { logAdminAction } from "@/lib/audit";
import type { SwimFinanceLedgerState } from "@/lib/swim-finance";
import {
  coachSalaryConfigSchema,
  FINANCE_LEDGER_SETTING_KEY,
  loadFinanceData,
  loadFinanceLedger,
} from "@/lib/swim-finance-server";
import { STALE_SETTING_ERROR, writeSettingIfUnchanged } from "@/lib/setting-store";

export const dynamic = "force-dynamic";

const customExpenseSchema = z.object({
  id: z.string(),
  label: z.string().min(1),
  category: z.enum(["coach", "pool_extra", "marketing", "equipment", "admin", "tax_bank", "other"]),
  amountDA: z.number().min(0),
  date: z.string(),
  monthKey: z.string(),
  recurring: z.boolean().default(false),
  status: z.enum(["paid", "pending"]).default("paid"),
  notes: z.string().optional(),
  department: z.enum(["sports", "events", "store"]).optional(),
});

const financeGoalsSchema = z.object({
  netProfitTargetDA: z.number().min(0),
  revenueTargetDA: z.number().min(0),
  assignedClientsTarget: z.number().min(0),
  collectionRateTargetPct: z.number().min(0).max(100),
  maxExpenseRatioPct: z.number().min(0).max(100),
});

const financeSnapshotSchema = z.object({
  id: z.string(),
  label: z.string(),
  periodKey: z.string(),
  createdAt: z.string(),
  assignedClientsCount: z.number(),
  revenuePaidDA: z.number(),
  revenueStillToPayDA: z.number(),
  totalRevenueDA: z.number(),
  poolExpenseDA: z.number(),
  coachSalaryDA: z.number(),
  otherExpenseDA: z.number(),
  totalExpensesDA: z.number(),
  netProfitDA: z.number(),
  marginPct: z.number(),
});

const saveFinanceLedgerSchema = z.object({
  coachSalaries: z.record(z.string(), coachSalaryConfigSchema).optional(),
  customExpenses: z.array(customExpenseSchema).optional(),
  goals: financeGoalsSchema.optional(),
  snapshots: z.array(financeSnapshotSchema).optional(),
  defaultAccountingBasis: z.enum(["accrual", "cash"]).optional(),
  defaultPoolBasis: z.enum(["poolpaid_only", "all_assigned"]).optional(),
  defaultRecognitionMode: z.enum(["full_contract", "monthly_amortized"]).optional(),
  includeEquipmentMargin: z.boolean().optional(),
  baseVersion: z.string().nullable().optional(),
});

export async function GET(request: NextRequest) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;

  const includeMembers = request.nextUrl.searchParams.get("includeMembers") === "true";

  try {
    return NextResponse.json(
      await loadFinanceData(includeMembers),
      {
        headers: {
          "Cache-Control": "private, no-cache, no-store, must-revalidate",
        },
      }
    );
  } catch (err: unknown) {
    logger.error("GET /api/admin/swim/finance error:", err);
    return NextResponse.json({ error: "Failed to load swim finance data" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;

  try {
    const rawBody = await request.json().catch(() => ({}));
    const parsed = saveFinanceLedgerSchema.safeParse(rawBody);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid finance ledger payload", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { ledger: current } = await loadFinanceLedger();
    const updated: SwimFinanceLedgerState = {
      coachSalaries: parsed.data.coachSalaries ?? current.coachSalaries,
      customExpenses: parsed.data.customExpenses ?? current.customExpenses,
      goals: parsed.data.goals ?? current.goals,
      snapshots: parsed.data.snapshots ?? current.snapshots,
      defaultAccountingBasis:
        parsed.data.defaultAccountingBasis ?? current.defaultAccountingBasis,
      defaultPoolBasis: parsed.data.defaultPoolBasis ?? current.defaultPoolBasis,
      defaultRecognitionMode:
        parsed.data.defaultRecognitionMode ?? current.defaultRecognitionMode,
      includeEquipmentMargin:
        parsed.data.includeEquipmentMargin ?? current.includeEquipmentMargin,
      updatedAt: new Date().toISOString(),
    };

    const version = await writeSettingIfUnchanged(
      FINANCE_LEDGER_SETTING_KEY,
      JSON.stringify(updated),
      parsed.data.baseVersion ?? null
    );
    if (version === null) {
      return NextResponse.json({ error: STALE_SETTING_ERROR }, { status: 409 });
    }

    await logAdminAction(
      session.user.id,
      "UPDATE_SWIM_FINANCE_LEDGER",
      "SwimFinance",
      JSON.stringify({
        coachesConfigured: Object.keys(updated.coachSalaries || {}).length,
        expensesCount: (updated.customExpenses || []).length,
        snapshotsCount: (updated.snapshots || []).length,
      })
    ).catch(() => {});

    return NextResponse.json({ success: true, ledger: updated, version });
  } catch (err: unknown) {
    logger.error("POST /api/admin/swim/finance error:", err);
    return NextResponse.json({ error: "Failed to save swim finance ledger" }, { status: 500 });
  }
}
