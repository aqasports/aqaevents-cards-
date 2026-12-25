import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminSession } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { STALE_SETTING_ERROR, writeSettingIfUnchanged } from "@/lib/setting-store";

export const dynamic = "force-dynamic";

const BORDEREAUX_SETTING_KEY = "swim_pool_bordereaux";

const poolClientMergeSchema = z.object({
  id: z.string(),
  displayName: z.string(),
  memberIds: z.array(z.string()),
  groupDisplayOverride: z.string().optional(),
  manualPriceOverride: z.number().optional(),
  monthOverride: z.string().optional(),
  createdAt: z.string().optional(),
});

const bordereauItemSchema = z.object({
  id: z.string(),
  title: z.string(),
  referenceNumber: z.string(),
  date: z.string(),
  month: z.string(),
  year: z.string(),
  poolId: z.string(),
  memberIds: z.array(z.string()),
  memberMonths: z.record(z.string(), z.string()).optional(),
  merges: z.array(poolClientMergeSchema).optional(),
  paidSnapshot: z
    .array(
      z.object({
        memberId: z.string(),
        swimId: z.string(),
        month: z.string(),
        billingMode: z.enum(["monthly", "session"]),
        sessionsConsumed: z.number().optional(),
        hoursConsumed: z.number().optional(),
        priceDA: z.number(),
      })
    )
    .optional(),
  customRows: z.array(
    z.object({
      id: z.string(),
      fullName: z.string(),
      groupOrNote: z.string().optional(),
      poolPriceDA: z.number(),
      month: z.string().optional(),
    })
  ).default([]),
  paymentStatus: z.enum(["unpaid", "paid"]).default("unpaid"),
  paidAt: z.string().optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

const saveBordereauxSchema = z.object({
  baseVersion: z.string().nullable().optional(),
  bordereaux: z.array(bordereauItemSchema),
});

export async function GET() {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;

  try {
    const setting = await prisma.platformSetting.findUnique({
      where: { key: BORDEREAUX_SETTING_KEY },
    });

    if (!setting?.value) {
      return NextResponse.json({ bordereaux: [], version: setting?.updatedAt?.toISOString() ?? null });
    }

    const parsed = JSON.parse(setting.value);
    const validList = Array.isArray(parsed) ? parsed : [];
    return NextResponse.json({ bordereaux: validList, version: setting.updatedAt?.toISOString() ?? null });
  } catch (err: unknown) {
    logger.error("GET swim pool bordereaux error:", err);
    return NextResponse.json({ error: "Failed to fetch bordereaux" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;

  try {
    const rawBody = await request.json().catch(() => ({}));
    const parsed = saveBordereauxSchema.safeParse(rawBody);

    if (!parsed.success) {
      return NextResponse.json(
        { error: "Invalid bordereaux payload", details: parsed.error.flatten() },
        { status: 400 }
      );
    }

    const { bordereaux } = parsed.data;

    const version = await writeSettingIfUnchanged(
      BORDEREAUX_SETTING_KEY,
      JSON.stringify(bordereaux),
      parsed.data.baseVersion ?? null
    );
    if (version === null) {
      return NextResponse.json({ error: STALE_SETTING_ERROR }, { status: 409 });
    }

    return NextResponse.json({ success: true, count: bordereaux.length, version });
  } catch (err: unknown) {
    logger.error("POST swim pool bordereaux error:", err);
    return NextResponse.json({ error: "Failed to save bordereaux" }, { status: 500 });
  }
}
