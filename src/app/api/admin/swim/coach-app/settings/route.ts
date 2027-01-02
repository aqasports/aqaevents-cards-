import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdminSession } from "@/lib/api-auth";
import { getFlag, setFlag } from "@/lib/feature-flags";
import { logAdminAction } from "@/lib/audit";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

const ANNOUNCEMENT = "coach_app_announcement";
const REMINDER = "coach_app_reminder_minutes";

export async function GET() {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;

  try {
    const [loginOpen, rows] = await Promise.all([
      getFlag("coach_app_enabled", true),
      prisma.platformSetting.findMany({ where: { key: { in: [ANNOUNCEMENT, REMINDER] } } }),
    ]);
    const value = (key: string) => rows.find((row) => row.key === key)?.value;
    return NextResponse.json({
      loginOpen,
      announcement: value(ANNOUNCEMENT) ?? "",
      reminderMinutes: Number(value(REMINDER)) || 10,
    });
  } catch (err) {
    logger.error("[admin/coach-app/settings] GET failed:", err);
    return NextResponse.json({ error: "FAILED" }, { status: 500 });
  }
}

const settingsSchema = z.object({
  loginOpen: z.boolean(),
  announcement: z.string().trim().max(300),
  reminderMinutes: z.number().int().min(5).max(60),
});

export async function PUT(request: NextRequest) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;

  const parsed = settingsSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "INVALID" }, { status: 400 });
  const { loginOpen, announcement, reminderMinutes } = parsed.data;

  try {
    await setFlag("coach_app_enabled", loginOpen);
    await prisma.$transaction(
      [
        [ANNOUNCEMENT, announcement],
        [REMINDER, String(reminderMinutes)],
      ].map(([key, value]) => prisma.platformSetting.upsert({ where: { key }, create: { key, value }, update: { value } }))
    );
    await logAdminAction(session.user.id, "ADMIN_COACH_APP_CONFIG_UPDATED", "coach_app", JSON.stringify(parsed.data));
    return NextResponse.json({ ok: true });
  } catch (err) {
    logger.error("[admin/coach-app/settings] PUT failed:", err);
    return NextResponse.json({ error: "FAILED" }, { status: 500 });
  }
}
