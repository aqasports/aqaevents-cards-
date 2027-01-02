import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdminSession } from "@/lib/api-auth";
import { hashPassword } from "@/lib/coach-auth";
import { clearCoachFailures } from "@/lib/coach-lockout";
import { sendCoachPushNotification } from "@/lib/coach-push";
import { normalizeMemberPhone } from "@/lib/member-contract";
import { logAdminAction } from "@/lib/audit";
import { logger } from "@/lib/logger";
import { accountAccess, buildCoachAccessMessage, endCoachSessions, generateCoachPassword } from "@/lib/app-access";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" } as const;
/** `error` is a code: the screen shows it in the language of the staff member. */
const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers: NO_STORE });

/** Every active coach with the state of its AQA Coaches login. */
export async function GET() {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;

  try {
    const coaches = await prisma.coach.findMany({
      where: { active: true },
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        _count: { select: { groupAssignments: { where: { endsOn: null, group: { active: true } } } } },
        account: {
          select: {
            email: true,
            role: true,
            loginEnabled: true,
            lastLoginAt: true,
            authSessions: {
              where: { revokedAt: null },
              orderBy: { lastUsedAt: "desc" },
              take: 10,
              select: { lastUsedAt: true, expiresAt: true, pushToken: true },
            },
          },
        },
      },
    });

    return NextResponse.json(
      {
        coaches: coaches.map(({ _count, account, ...coach }) => ({
          ...coach,
          email: account?.email ?? coach.email,
          groupCount: _count.groupAssignments,
          role: account?.role ?? null,
          ...(account
            ? accountAccess({ ...account, sessions: account.authSessions })
            : { state: "none", lastActiveAt: null, alertsOn: false }),
        })),
      },
      { headers: NO_STORE }
    );
  } catch (err) {
    logger.error("[admin/coach-app] GET failed:", err);
    return fail("FAILED", 500);
  }
}

const login = {
  coachId: z.string().min(1),
  email: z.string().trim().toLowerCase().email().max(200),
  phone: z.string().trim().max(30),
  role: z.enum(["head_coach", "coach", "assistant"]),
};

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create"), ...login }),
  z.object({ action: z.literal("update"), ...login }),
  z.object({ action: z.literal("reset_password"), coachId: login.coachId }),
  z.object({ action: z.literal("set_enabled"), coachId: login.coachId, enabled: z.boolean() }),
  z.object({ action: z.literal("sign_out"), coachId: login.coachId }),
  z.object({ action: z.literal("test_alert"), coachId: login.coachId }),
]);

export async function POST(request: NextRequest) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;

  const parsed = actionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return fail(parsed.error.issues.some((i) => i.path[0] === "email") ? "BAD_EMAIL" : "INVALID", 400);
  }
  const input = parsed.data;

  try {
    const coach = await prisma.coach.findUnique({
      where: { id: input.coachId },
      select: { id: true, name: true, phone: true, active: true, account: { select: { id: true, email: true } } },
    });
    if (!coach || !coach.active) return fail("NOT_FOUND", 404);

    const log = (details: Record<string, unknown>) =>
      logAdminAction(
        session.user.id,
        "ADMIN_COACH_ACCOUNT_SAVED",
        coach.name,
        JSON.stringify({ coachId: coach.id, change: input.action, ...details })
      );
    /** The password is in this answer only: it is stored hashed and never logged. */
    const withPassword = (email: string, phone: string | null, password: string) => {
      const digits = normalizeMemberPhone(phone);
      return NextResponse.json(
        {
          email,
          password,
          message: buildCoachAccessMessage(coach.name, email, password),
          whatsappUrl: digits ? `https://wa.me/${digits}` : null,
        },
        { headers: NO_STORE }
      );
    };

    if (input.action === "create" || input.action === "update") {
      const { email, role } = input;
      const phone = input.phone || null;
      if (phone && !normalizeMemberPhone(phone)) return fail("BAD_PHONE", 400);
      if (input.action === "create" && coach.account) return fail("HAS_ACCOUNT", 409);
      if (input.action === "update" && !coach.account) return fail("NO_ACCOUNT", 404);

      const password = input.action === "create" ? generateCoachPassword() : null;
      const passwordHash = password ? await hashPassword(password) : null;
      try {
        await prisma.$transaction([
          prisma.coach.update({ where: { id: coach.id }, data: { email, phone } }),
          passwordHash
            ? prisma.coachAccount.create({ data: { coachId: coach.id, email, role, passwordHash, loginEnabled: true } })
            : prisma.coachAccount.update({ where: { coachId: coach.id }, data: { email, role } }),
        ]);
      } catch (err) {
        if ((err as { code?: string })?.code !== "P2002") throw err;
        const samePhone = phone && (await prisma.coach.findFirst({ where: { phone, id: { not: coach.id } }, select: { id: true } }));
        return fail(samePhone ? "PHONE_USED" : "EMAIL_USED", 409);
      }
      await log({ email, role });
      return password ? withPassword(email, phone, password) : NextResponse.json({ ok: true }, { headers: NO_STORE });
    }

    const account = coach.account;
    if (!account) return fail("NO_ACCOUNT", 404);

    if (input.action === "reset_password") {
      const password = generateCoachPassword();
      const passwordHash = await hashPassword(password);
      await prisma.$transaction([
        prisma.coachAccount.update({ where: { id: account.id }, data: { passwordHash } }),
        endCoachSessions(account.id),
      ]);
      // 10 wrong passwords lock the login for 15 minutes: the new one must work at once.
      await clearCoachFailures(account.email);
      await log({});
      return withPassword(account.email, coach.phone, password);
    }

    if (input.action === "test_alert") {
      const devices = await sendCoachPushNotification({
        coachIds: [coach.id],
        title: "AQA Coaches",
        body: "Notification de test : les notifications fonctionnent sur ce téléphone.",
      });
      return NextResponse.json({ devices }, { headers: NO_STORE });
    }

    if (input.action === "set_enabled") {
      await prisma.coachAccount.update({ where: { id: account.id }, data: { loginEnabled: input.enabled } });
      await log({ loginEnabled: input.enabled });
    } else {
      await endCoachSessions(account.id);
      await log({});
    }
    return NextResponse.json({ ok: true }, { headers: NO_STORE });
  } catch (err) {
    logger.error("[admin/coach-app] POST failed:", err);
    return fail("FAILED", 500);
  }
}
