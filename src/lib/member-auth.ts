import crypto from "crypto";
import bcrypt from "bcryptjs";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { checkAndIncrement, getClientIp } from "@/lib/rate-limit";
import { extractFirstName } from "@/lib/swim-groups";
import { withMemberLock } from "@/lib/swim-member-lock";
import {
  MEMBER_INVITE_CODE_ALPHABET,
  MEMBER_INVITE_CODE_LENGTH,
  normalizeInviteCode,
  type MemberAccountProfile,
  type MemberApiErrorCode,
  type MemberRelation,
  type MemberSwimmerSummary,
  type MemberTokenResponse,
} from "@/lib/member-contract";

// Production database trips cost 0.7-10 s each, so the access token is checked without any lookup.
// A disabled account therefore loses access at its next refresh, at most one access-token lifetime later.
export const MEMBER_ACCESS_TOKEN_TTL_SEC = 60 * 60; // 60 minutes
// Sliding: every refresh starts a new 180-day window. Parents who open the app rarely keep access.
export const MEMBER_REFRESH_TOKEN_TTL_MS = 180 * 24 * 60 * 60 * 1000;
export const MEMBER_INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
// A slow request can time out on the phone after the server already used the code.
// The same phone may use the same code again for this long, so a retry still signs in.
export const MEMBER_INVITE_RETRY_GRACE_MS = 15 * 60 * 1000;

const MEMBER_TOKEN_AUDIENCE = "aqa-member";

type Db = typeof prisma | Prisma.TransactionClient;

// ---------------------------------------------------------------------------
// Keys
// ---------------------------------------------------------------------------

function getRootSecret(): string {
  const secret = process.env.MEMBER_AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!secret && process.env.NODE_ENV === "production") {
    throw new Error("MEMBER_AUTH_SECRET or NEXTAUTH_SECRET must be set in production");
  }
  return secret || "aqa_member_auth_dev_secret_only";
}

/**
 * One key per purpose, derived from the root secret. When MEMBER_AUTH_SECRET is not set and the
 * root falls back to NEXTAUTH_SECRET (shared with the coach tokens), member tokens and invite hashes
 * still use keys of their own.
 */
function deriveKey(purpose: "access" | "invite" | "refresh"): Buffer {
  return crypto.createHmac("sha256", getRootSecret()).update(`aqa-member-${purpose}-v1`).digest();
}

function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

// ---------------------------------------------------------------------------
// Access tokens (HS256, stateless)
// ---------------------------------------------------------------------------

export interface MemberAccessTokenPayload {
  sub: string; // MemberAccount id
  sid: string; // MemberAuthSession id
  aud: typeof MEMBER_TOKEN_AUDIENCE;
  iat: number;
  exp: number;
}

const TOKEN_HEADER = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");

function signTokenPart(data: string): string {
  return crypto.createHmac("sha256", deriveKey("access")).update(data).digest("base64url");
}

export function signMemberAccessToken(
  accountId: string,
  sessionId: string,
  nowSec: number = Math.floor(Date.now() / 1000)
): string {
  const payload: MemberAccessTokenPayload = {
    sub: accountId,
    sid: sessionId,
    aud: MEMBER_TOKEN_AUDIENCE,
    iat: nowSec,
    exp: nowSec + MEMBER_ACCESS_TOKEN_TTL_SEC,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${TOKEN_HEADER}.${body}.${signTokenPart(`${TOKEN_HEADER}.${body}`)}`;
}

export function verifyMemberAccessToken(
  token: string,
  nowSec: number = Math.floor(Date.now() / 1000)
): MemberAccessTokenPayload | null {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [header, body, signature] = parts;
    if (header !== TOKEN_HEADER) return null;
    if (!safeEqual(signature, signTokenPart(`${header}.${body}`))) return null;

    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Partial<MemberAccessTokenPayload>;
    if (payload.aud !== MEMBER_TOKEN_AUDIENCE) return null;
    if (typeof payload.sub !== "string" || !payload.sub) return null;
    if (typeof payload.sid !== "string" || !payload.sid) return null;
    if (typeof payload.exp !== "number" || payload.exp <= nowSec) return null;
    if (typeof payload.iat !== "number") return null;
    return payload as MemberAccessTokenPayload;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Refresh tokens and invite codes
// ---------------------------------------------------------------------------

export function hashMemberRefreshToken(rawToken: string): string {
  return crypto.createHash("sha256").update(rawToken).digest("hex");
}

export function generateInviteCode(): string {
  let code = "";
  for (let i = 0; i < MEMBER_INVITE_CODE_LENGTH; i++) {
    code += MEMBER_INVITE_CODE_ALPHABET[crypto.randomInt(MEMBER_INVITE_CODE_ALPHABET.length)];
  }
  return code;
}

/** Keyed hash, so a copy of the database does not reveal usable codes. */
export function hashInviteCode(code: string): string {
  return crypto.createHmac("sha256", deriveKey("invite")).update(normalizeInviteCode(code)).digest("hex");
}

export function relationForCategory(category: string | null | undefined): MemberRelation {
  return category === "enfants" ? "parent" : "self";
}

// ---------------------------------------------------------------------------
// Sessions
// ---------------------------------------------------------------------------

export interface MemberDeviceInfo {
  platform?: string | null;
  deviceLabel?: string | null;
  appVersion?: string | null;
  pushToken?: string | null;
}

/** One insert. Returns the raw refresh token, which is never stored. */
export async function createMemberAuthSession(
  db: Db,
  accountId: string,
  device: MemberDeviceInfo = {},
  refreshToken: string = crypto.randomBytes(32).toString("hex")
): Promise<MemberTokenResponse & { sessionId: string }> {
  const session = await db.memberAuthSession.create({
    data: {
      accountId,
      refreshTokenHash: hashMemberRefreshToken(refreshToken),
      platform: device.platform || null,
      deviceLabel: device.deviceLabel || null,
      appVersion: device.appVersion || null,
      pushToken: device.pushToken || null,
      expiresAt: new Date(Date.now() + MEMBER_REFRESH_TOKEN_TTL_MS),
    },
    select: { id: true },
  });
  return {
    accessToken: signMemberAccessToken(accountId, session.id),
    refreshToken,
    expiresIn: MEMBER_ACCESS_TOKEN_TTL_SEC,
    sessionId: session.id,
  };
}

export type MemberAuthResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: MemberApiErrorCode; status: number };

// A phone that lost the reply to a refresh sends the same token again. Within this window it gets
// the same new token back, instead of being treated as a thief.
export const MEMBER_REFRESH_RETRY_GRACE_MS = 2 * 60 * 1000;

/** Derived from the current token, so the same new one can be sent twice without storing it. */
export function nextMemberRefreshToken(rawToken: string): string {
  return crypto.createHmac("sha256", deriveKey("refresh")).update(rawToken).digest("hex");
}

/** The pair already issued for this token, while the session it opened is still active. */
async function resendRotation(rawToken: string, accountId: string): Promise<MemberTokenResponse | null> {
  const refreshToken = nextMemberRefreshToken(rawToken);
  const next = await prisma.memberAuthSession.findUnique({
    where: { refreshTokenHash: hashMemberRefreshToken(refreshToken) },
    select: { id: true, accountId: true, revokedAt: true, expiresAt: true },
  });
  if (!next || next.accountId !== accountId || next.revokedAt || next.expiresAt <= new Date()) return null;
  return {
    accessToken: signMemberAccessToken(accountId, next.id),
    refreshToken,
    expiresIn: MEMBER_ACCESS_TOKEN_TTL_SEC,
  };
}

/**
 * Rotates a refresh token: the old session is revoked and a new one created in one transaction.
 * Presenting an already revoked token means it was copied, so every session of the account ends,
 * except for the retry described above.
 */
export async function rotateMemberAuthSession(
  rawRefreshToken: string
): Promise<MemberAuthResult<MemberTokenResponse>> {
  const existing = await prisma.memberAuthSession.findUnique({
    where: { refreshTokenHash: hashMemberRefreshToken(rawRefreshToken) },
    select: {
      id: true,
      accountId: true,
      revokedAt: true,
      expiresAt: true,
      platform: true,
      deviceLabel: true,
      appVersion: true,
      pushToken: true,
      account: { select: { loginEnabled: true } },
    },
  });

  if (!existing) return { ok: false, error: "UNAUTHORIZED", status: 401 };

  if (existing.revokedAt) {
    if (Date.now() - existing.revokedAt.getTime() < MEMBER_REFRESH_RETRY_GRACE_MS) {
      const again = await resendRotation(rawRefreshToken, existing.accountId);
      if (again) {
        if (!existing.account.loginEnabled) return { ok: false, error: "ACCOUNT_DISABLED", status: 403 };
        return { ok: true, data: again };
      }
    }
    await prisma.memberAuthSession.updateMany({
      where: { accountId: existing.accountId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    logger.warn(`[member-auth] Refresh token reuse for account ${existing.accountId}; all sessions revoked.`);
    return { ok: false, error: "UNAUTHORIZED", status: 401 };
  }

  if (existing.expiresAt <= new Date()) return { ok: false, error: "UNAUTHORIZED", status: 401 };
  if (!existing.account.loginEnabled) return { ok: false, error: "ACCOUNT_DISABLED", status: 403 };

  const rotated = await prisma.$transaction(async (tx) => {
    const revoked = await tx.memberAuthSession.updateMany({
      where: { id: existing.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    // A parallel refresh already used this token: treat it as used, do not issue a second pair.
    if (revoked.count !== 1) return null;
    return createMemberAuthSession(tx, existing.accountId, existing, nextMemberRefreshToken(rawRefreshToken));
  });

  if (!rotated) {
    const again = await resendRotation(rawRefreshToken, existing.accountId);
    return again ? { ok: true, data: again } : { ok: false, error: "UNAUTHORIZED", status: 401 };
  }
  const { sessionId: _sessionId, ...tokens } = rotated;
  void _sessionId;
  return { ok: true, data: tokens };
}

export async function revokeMemberAuthSession(rawRefreshToken: string): Promise<void> {
  await prisma.memberAuthSession.updateMany({
    // Also the pair a lost reply may have left behind, so signing out ends both.
    where: {
      refreshTokenHash: {
        in: [rawRefreshToken, nextMemberRefreshToken(rawRefreshToken)].map(hashMemberRefreshToken),
      },
      revokedAt: null,
    },
    data: { revokedAt: new Date() },
  });
}

// ---------------------------------------------------------------------------
// Account profile
// ---------------------------------------------------------------------------

export const memberAccountProfileSelect = {
  id: true,
  phone: true,
  passwordHash: true, // only to tell the app whether there is one, never returned
  locale: true,
  loginEnabled: true,
  links: {
    orderBy: { createdAt: "asc" },
    select: {
      relation: true,
      member: { select: { id: true, swimId: true, fullName: true, category: true, photoUrl: true } },
    },
  },
} satisfies Prisma.MemberAccountSelect;

export type MemberAccountWithLinks = Prisma.MemberAccountGetPayload<{
  select: typeof memberAccountProfileSelect;
}>;

export interface SwimmerSummarySource {
  id: string;
  swimId: string;
  fullName: string;
  category: string;
  photoUrl: string | null;
}

export function toSwimmerSummary(member: SwimmerSummarySource, relation: string): MemberSwimmerSummary {
  return {
    id: member.id,
    swimId: member.swimId,
    firstName: extractFirstName(member.fullName),
    fullName: member.fullName,
    category: member.category,
    relation: relation === "parent" ? "parent" : "self",
    photoUrl: member.photoUrl ?? null,
  };
}

/**
 * Builds the profile sent to the app. `extra` adds a swimmer linked in the same request,
 * which the account read made before the link does not contain yet.
 */
export function buildMemberAccountProfile(
  account: MemberAccountWithLinks,
  extra?: { member: SwimmerSummarySource; relation: string }
): MemberAccountProfile {
  const swimmers = account.links.map((link) => toSwimmerSummary(link.member, link.relation));
  if (extra && !swimmers.some((s) => s.id === extra.member.id)) {
    swimmers.push(toSwimmerSummary(extra.member, extra.relation));
  }
  return {
    id: account.id,
    phone: account.phone,
    hasPassword: Boolean(account.passwordHash),
    locale: account.locale,
    swimmers,
  };
}

// ---------------------------------------------------------------------------
// Swim cards
// ---------------------------------------------------------------------------

/** The phone's random key, hashed like a refresh token: only that phone can present it again. */
export const hashMemberDeviceKey = hashMemberRefreshToken;

/**
 * Counts every card used from one address, accepted ones too: a card's code is public, so taking many free
 * cards would otherwise look like many good sign-ins. Wide enough for a full evening on the club Wi-Fi.
 */
export async function tooManyCards(request: NextRequest): Promise<boolean> {
  const { limited } = await checkAndIncrement(`member_card_day:${getClientIp(request)}`, {
    windowMs: 24 * 60 * 60_000,
    max: 100,
  });
  return limited;
}

/**
 * The first phone that scans a card owns it. The public profile page shows the card's QR, so a card whose
 * swimmer already has an app account opens nothing more, except for that same account or phone.
 * A blocked account keeps its link, so scanning again does not get round the block.
 */
export async function claimSwimCard(
  cardToken: string,
  who: { accountId: string } | { deviceKeyHash: string }
): Promise<MemberAuthResult<{ accountId: string; memberId: string }>> {
  const card = await prisma.swimCard.findUnique({
    where: { publicToken: cardToken },
    select: { status: true, member: { select: { id: true, category: true } } },
  });
  if (!card?.member || card.status !== "active") return { ok: false, error: "INVALID_CARD", status: 404 };
  const { id: memberId, category } = card.member;

  return withMemberLock(memberId, async (tx): Promise<MemberAuthResult<{ accountId: string; memberId: string }>> => {
    const links = await tx.memberAccountLink.findMany({
      where: { memberId },
      select: { accountId: true, account: { select: { deviceKeyHash: true } } },
    });
    const mine = links.find((link) =>
      "accountId" in who ? link.accountId === who.accountId : link.account.deviceKeyHash === who.deviceKeyHash
    );
    if (mine) return { ok: true, data: { accountId: mine.accountId, memberId } };
    if (links.length > 0) return { ok: false, error: "CARD_TAKEN", status: 409 };

    const relation = relationForCategory(category);
    if ("accountId" in who) {
      await tx.memberAccountLink.create({ data: { accountId: who.accountId, memberId, relation } });
      return { ok: true, data: { accountId: who.accountId, memberId } };
    }
    const created = await tx.memberAccount.create({
      data: { deviceKeyHash: who.deviceKeyHash, links: { create: { memberId, relation } } },
      select: { id: true },
    });
    return { ok: true, data: { accountId: created.id, memberId } };
  });
}

// ---------------------------------------------------------------------------
// Passwords
// ---------------------------------------------------------------------------

export const hashMemberPassword = (password: string) => bcrypt.hash(password, 10);

/** The account of this swimmer that has this password. A swimmer can have several: both parents, for example. */
export async function findAccountByPassword(
  swimNumber: string,
  password: string
): Promise<{ accountId: string; memberId: string } | null> {
  const links = await prisma.memberAccountLink.findMany({
    // The printed card shows two numbers of the same form: the swimmer's and the card's.
    where: {
      account: { passwordHash: { not: null } },
      member: { OR: [{ swimId: swimNumber }, { card: { cardCode: swimNumber, status: "active" } }] },
    },
    orderBy: { createdAt: "asc" },
    select: { accountId: true, memberId: true, account: { select: { passwordHash: true } } },
  });
  // Same work when there is no account, so the answer time does not tell which numbers have one.
  if (links.length === 0) await hashMemberPassword(password);
  for (const link of links) {
    if (link.account.passwordHash && (await bcrypt.compare(password, link.account.passwordHash))) {
      return { accountId: link.accountId, memberId: link.memberId };
    }
  }
  return null;
}

/** Last step of a card or password sign-in: reads the account, opens this phone's session. */
export async function openMemberSession(
  found: { accountId: string; memberId: string },
  device: MemberDeviceInfo & { deviceKey?: string }
): Promise<NextResponse> {
  const account = await prisma.memberAccount.findUnique({
    where: { id: found.accountId },
    select: memberAccountProfileSelect,
  });
  if (!account?.loginEnabled) return memberError("ACCOUNT_DISABLED", 403);
  const [{ accessToken, refreshToken, expiresIn }] = await Promise.all([
    createMemberAuthSession(prisma, account.id, device),
    prisma.memberAccount.update({
      where: { id: account.id },
      data: {
        lastLoginAt: new Date(),
        ...(device.deviceKey ? { deviceKeyHash: hashMemberDeviceKey(device.deviceKey) } : {}),
      },
      select: { id: true },
    }),
  ]);
  return memberJson({
    accessToken,
    refreshToken,
    expiresIn,
    account: buildMemberAccountProfile(account),
    linkedSwimmerId: found.memberId,
  });
}

// ---------------------------------------------------------------------------
// Invites
// ---------------------------------------------------------------------------

export const inviteRedeemSelect = {
  id: true,
  memberId: true,
  phone: true,
  relation: true,
  expiresAt: true,
  usedAt: true,
  usedByAccountId: true,
  member: { select: { id: true, swimId: true, fullName: true, category: true, photoUrl: true } },
} satisfies Prisma.MemberInviteSelect;

export type RedeemableInvite = Prisma.MemberInviteGetPayload<{ select: typeof inviteRedeemSelect }>;

/** Claims the invite for an account. Idempotent for the same account within the retry grace. */
export async function claimInvite(db: Db, invite: RedeemableInvite, accountId: string): Promise<boolean> {
  const now = new Date();
  const claimed = await db.memberInvite.updateMany({
    where: {
      id: invite.id,
      expiresAt: { gt: now },
      OR: [
        { usedAt: null },
        {
          usedByAccountId: accountId,
          usedAt: { gt: new Date(now.getTime() - MEMBER_INVITE_RETRY_GRACE_MS) },
        },
      ],
    },
    data: { usedAt: now, usedByAccountId: accountId },
  });
  return claimed.count === 1;
}

/** WhatsApp text staff send with the code: French then Arabic, Western digits only. */
export function buildMemberInviteMessage(firstName: string, formattedCode: string, downloadUrl?: string): string {
  const name = firstName.trim();
  const fr = `Salam${name ? ` ${name}` : ""}, voici le code d'accès à l'application AQA Members : ${formattedCode}. Il est valable 7 jours et ne fonctionne qu'avec ce numéro de téléphone.`;
  const ar = `السلام عليكم${name ? ` ${name}` : ""}، هذا رمز الدخول إلى تطبيق AQA Members: ${formattedCode}. صالح لمدة 7 أيام ويعمل فقط مع رقم الهاتف هذا.`;
  if (!downloadUrl) return `${fr}\n\n${ar}`;
  return `${fr}\nTélécharger l'application : ${downloadUrl}\n\n${ar}\nتحميل التطبيق: ${downloadUrl}`;
}

export function buildMemberInviteWhatsAppUrl(phoneDigits: string, message: string): string {
  return `https://wa.me/${phoneDigits}?text=${encodeURIComponent(message)}`;
}

/** True when the invite can no longer be used by this account (expired, or used by someone else). */
export function isInviteSpent(invite: RedeemableInvite, accountId: string | null, now = new Date()): boolean {
  if (invite.expiresAt <= now) return true;
  if (!invite.usedAt) return false;
  const withinGrace = now.getTime() - invite.usedAt.getTime() < MEMBER_INVITE_RETRY_GRACE_MS;
  return !(withinGrace && accountId !== null && invite.usedByAccountId === accountId);
}

// ---------------------------------------------------------------------------
// Route helpers
// ---------------------------------------------------------------------------

const NO_STORE = { "Cache-Control": "no-store" } as const;

export function memberJson(body: unknown, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

export function memberError(code: MemberApiErrorCode, status: number): NextResponse {
  return memberJson({ error: code }, status);
}

/** Verifies the Bearer access token. No database trip. */
export function requireMemberAuth(
  req: NextRequest
): { ok: true; accountId: string; sessionId: string } | { ok: false; response: NextResponse } {
  const header = req.headers.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  const payload = token ? verifyMemberAccessToken(token) : null;
  if (!payload) return { ok: false, response: memberError("UNAUTHORIZED", 401) };
  return { ok: true, accountId: payload.sub, sessionId: payload.sid };
}

export async function readJsonBody(req: NextRequest): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    return null;
  }
}
