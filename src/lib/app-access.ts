import crypto from "crypto";
import { prisma } from "@/lib/prisma";

/** What the ERP shows for one app login. */
export type AppAccessState = "none" | "invited" | "expired" | "never" | "connected" | "signed_out" | "blocked";

type SessionRow = { lastUsedAt: Date; expiresAt: Date; pushToken: string | null };
type AccountRow = { loginEnabled: boolean; lastLoginAt: Date | null; sessions: SessionRow[] };

/** Expects the sessions that were not revoked. An ended one (expiresAt in the past) still tells the last activity. */
export function accountAccess(account: AccountRow, now = new Date()) {
  const live = account.sessions.filter((s) => s.expiresAt > now);
  const times = [...account.sessions.map((s) => s.lastUsedAt), ...(account.lastLoginAt ? [account.lastLoginAt] : [])];
  const state: AppAccessState = !account.loginEnabled
    ? "blocked"
    : live.length > 0
      ? "connected"
      : account.lastLoginAt
        ? "signed_out"
        : "never";
  return {
    state,
    lastActiveAt: times.length > 0 ? new Date(Math.max(...times.map((t) => t.getTime()))) : null,
    alertsOn: live.some((s) => Boolean(s.pushToken)),
  };
}

const MEMBER_STATE_ORDER: AppAccessState[] = ["connected", "signed_out", "never", "blocked"];

/** One swimmer can be linked to several phones: the best one decides, then the latest invite. */
export function swimmerAccess(
  accounts: AccountRow[],
  invite: { usedAt: Date | null; expiresAt: Date } | null,
  now = new Date()
): { state: AppAccessState; lastActiveAt: Date | null } {
  const found = accounts.map((a) => accountAccess(a, now));
  const best = MEMBER_STATE_ORDER.map((state) => found.find((a) => a.state === state)).find(Boolean);
  if (best) return { state: best.state, lastActiveAt: best.lastActiveAt };
  const state = !invite || invite.usedAt ? "none" : invite.expiresAt > now ? "invited" : "expired";
  return { state, lastActiveAt: null };
}

// No 0/o, 1/l/i: the coach types it on a phone.
const PASSWORD_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

/** Three groups of four, for example to read aloud: about 59 bits. */
export function generateCoachPassword(): string {
  const group = () => Array.from({ length: 4 }, () => PASSWORD_ALPHABET[crypto.randomInt(PASSWORD_ALPHABET.length)]).join("");
  return `${group()}-${group()}-${group()}`;
}

/** Text the staff paste to the coach: French then Arabic. It is never put in a link. */
export function buildCoachAccessMessage(name: string, email: string, password: string): string {
  return [
    `Salam ${name}, voici ton accès à l'application AQA Coaches.`,
    `Email : ${email}`,
    `Mot de passe : ${password}`,
    "",
    `السلام عليكم ${name}، هذا دخولك إلى تطبيق AQA Coaches.`,
    `البريد الإلكتروني: ${email}`,
    `كلمة المرور: ${password}`,
  ].join("\n");
}

/**
 * Ends every open session of an account. They expire instead of being revoked: a revoked token that comes
 * back counts as stolen and would also end the session the person just opened with the new password.
 */
export const endCoachSessions = (accountId: string, db: Pick<typeof prisma, "coachAuthSession"> = prisma) =>
  db.coachAuthSession.updateMany({
    where: { accountId, revokedAt: null, expiresAt: { gt: new Date() } },
    data: { expiresAt: new Date() },
  });

export const endMemberSessions = (accountId: string) =>
  prisma.memberAuthSession.updateMany({
    where: { accountId, revokedAt: null, expiresAt: { gt: new Date() } },
    data: { expiresAt: new Date() },
  });
