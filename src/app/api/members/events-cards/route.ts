import type { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { getClientBalances } from "@/lib/balance";
import { cardQr } from "@/lib/member-home";
import { normalizeMemberPhone, type MemberEventsCard } from "@/lib/member-contract";
import { getEventCardUrl } from "@/lib/tokens";
import { memberError, memberJson, requireMemberAuth } from "@/lib/member-auth";

export const dynamic = "force-dynamic";

// More clients than this on one number is a desk or placeholder number, not a family.
const MAX_FAMILY_CARDS = 5;

/**
 * AQA Events cards recorded under the signed-in phone number. Credits and history only, no money.
 * Two round trips: the match, then balances and history. Numbers must be equal once written in
 * international form: an empty, short or look-alike number never matches.
 */
export async function GET(request: NextRequest) {
  const auth = requireMemberAuth(request);
  if (!auth.ok) return auth.response;

  try {
    // shortcut: phones are free text, so clients holding a card are matched here (under 100 today);
    // store a normalised phone column if they reach the thousands.
    const [account, clients] = await Promise.all([
      prisma.memberAccount.findUnique({
        where: { id: auth.accountId },
        select: { phone: true, loginEnabled: true },
      }),
      prisma.client.findMany({
        where: { archived: false, phone: { not: null }, cards: { some: { status: "active" } } },
        select: { id: true, phone: true },
      }),
    ]);
    if (!account) return memberError("UNAUTHORIZED", 401);
    if (!account.loginEnabled) return memberError("ACCOUNT_DISABLED", 403);

    // No number (account opened by a swim card): no Events card.
    const phone = normalizeMemberPhone(account.phone);
    const ids = phone ? clients.filter((c) => normalizeMemberPhone(c.phone) === phone).map((c) => c.id) : [];
    if (ids.length === 0 || ids.length > MAX_FAMILY_CARDS) return memberJson({ cards: [] });

    const [balances, holders] = await Promise.all([
      getClientBalances(ids),
      prisma.client.findMany({
        where: { id: { in: ids } },
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          fullName: true,
          cards: {
            where: { status: "active" },
            orderBy: { issuedAt: "desc" },
            take: 1,
            select: { cardCode: true, publicToken: true },
          },
          ledgerEntries: {
            orderBy: { createdAt: "desc" },
            take: 10,
            select: {
              delta: true,
              reason: true,
              createdAt: true,
              package: { select: { name: true } },
              redemption: { select: { activity: { select: { name: true } } } },
            },
          },
        },
      }),
    ]);

    const cards: MemberEventsCard[] = await Promise.all(
      holders
        .filter((h) => h.cards.length > 0)
        .map(async (h) => ({
          cardCode: h.cards[0].cardCode,
          holderName: h.fullName,
          balance: balances.get(h.id) ?? 0,
          qrDataUrl: await cardQr(getEventCardUrl(h.cards[0].publicToken)),
          history: h.ledgerEntries.map((e) => ({
            label: e.redemption?.activity?.name ?? e.package?.name ?? e.reason ?? null,
            delta: e.delta,
            date: e.createdAt.toISOString(),
          })),
        }))
    );
    return memberJson({ cards });
  } catch (err) {
    logger.error("[members/events-cards] failed:", err);
    return memberError("SERVER_ERROR", 500);
  }
}
