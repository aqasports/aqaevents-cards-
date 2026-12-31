/**
 * What the members app shows about money: paid, left to pay, history and longer plans.
 * Same rules as the ERP (getMemberPaymentSituation, getFormulaUpgradeOptions). Without a price
 * recorded for the swimmer there is no amount at all: the app never shows a guessed one.
 */
import type { Prisma } from "@prisma/client";
import type { MemberMoney, MemberRequest, MemberUpgrade } from "@/lib/member-contract";
import { summarizeApneaPacks } from "@/lib/swim-apnea";
import { getMemberPaymentSituation } from "@/lib/swim-groups";
import { getCardTier } from "@/lib/swim-pricing";
import {
  getEffectiveSubscriptionEnd,
  getFormulaUpgradeOptions,
  getStarterBillingCycles,
  isStarterFormula,
  upgradeCredit,
} from "@/lib/swim-subscription";

type SituationMember = NonNullable<Parameters<typeof getMemberPaymentSituation>[0]>;
interface PaymentRow {
  id: string;
  amount: number;
  method: string;
  notes: string | null;
  paidAt: Date;
}
export type MoneyMember = Omit<SituationMember, "payments"> & {
  category: string;
  payments: PaymentRow[];
  apneaPacks?: Array<{ sessionsTotal: number; priceDA: number; withFins: boolean }>;
};

/** What the money rules read about a swimmer. Notes hold the ERP's payment tags and are never returned. */
export const moneyMemberSelect = {
  id: true,
  swimId: true,
  fullName: true,
  category: true,
  level: true,
  groupId: true,
  groupStatus: true,
  notes: true,
  formula: true,
  duration: true,
  priceDA: true,
  paymentStatus: true,
  dateOfStart: true,
  subscriptionStart: true,
  subscriptionEnd: true,
  group: { select: { id: true, active: true } },
  apneaPacks: { select: { sessionsTotal: true, priceDA: true, withFins: true } },
  payments: {
    orderBy: { paidAt: "desc" },
    select: { id: true, amount: true, method: true, notes: true, paidAt: true, createdAt: true },
  },
} satisfies Prisma.SwimMemberSelect;

const isApnea = (category: string) => /apne/i.test(category);

/** Paid + left is always the total. Null when no payment is expected or no price is recorded. */
export function buildMemberMoney(member: MoneyMember, now: Date = new Date()): MemberMoney | null {
  const amounts = currentAmounts(member, now);
  if (!amounts || amounts.totalDA <= 0) return null;
  const leftDA = Math.min(amounts.leftDA, amounts.totalDA);
  const payments = member.payments.filter((p) => p.amount > 0);
  return {
    totalDA: amounts.totalDA,
    leftDA,
    paidDA: amounts.totalDA - leftDA,
    startedDue: leftDA > 0 && amounts.startedDue,
    months: amounts.months,
    allPaidDA: payments.reduce((sum, p) => sum + p.amount, 0),
    // Never the notes: they hold staff text and system tags.
    payments: payments.map((p) => ({
      id: p.id,
      amountDA: p.amount,
      method: p.method,
      date: p.paidAt.toISOString(),
    })),
  };
}

function currentAmounts(
  member: MoneyMember,
  now: Date
): { totalDA: number; leftDA: number; months: MemberMoney["months"]; startedDue: boolean } | null {
  if (isApnea(member.category) && member.apneaPacks?.length) {
    const totalDA = summarizeApneaPacks(member.apneaPacks, []).totalPriceDA;
    const paid = member.payments.reduce((sum, p) => sum + p.amount, 0);
    return { totalDA, leftDA: Math.max(0, totalDA - paid), months: null, startedDue: true };
  }

  const situation = getMemberPaymentSituation({ ...member, subscriptionEnd: getEffectiveSubscriptionEnd(member) }, now);
  if (!situation.isLinkedToPayment) return null;
  const price = situation.effectivePriceDA;
  if (price <= 0) return null;
  if (situation.isDebtOnly) return { totalDA: price, leftDA: situation.debt, months: null, startedDue: true };

  if (isStarterFormula(member.duration, member.formula)) {
    const billing = getStarterBillingCycles(member, now);
    const oldDebt = situation.debtDetails.hasDebt ? situation.debtDetails.amount : 0;
    const due = billing.currentDueMonthKey;
    const startedDue = oldDebt > 0 || billing.activeCycles.some((c) => !c.isUpcoming && c.debtDA > 0);
    // After the 25th the ERP only claims the month to come. When older months also miss money, the
    // season's total would not match what the ERP asks for, so only that month is shown.
    return billing.totalDebtDA + oldDebt === situation.debt
      ? {
          totalDA: billing.totalExpectedDA + oldDebt,
          leftDA: situation.debt,
          months: { from: billing.activeCycles[0]?.monthKey ?? due, to: billing.activeCycles.at(-1)?.monthKey ?? due },
          startedDue,
        }
      : { totalDA: price + oldDebt, leftDA: situation.debt, months: { from: due, to: due }, startedDue };
  }

  // Marked paid by staff without any payment recorded: the amounts are not known.
  if (member.paymentStatus === "paid" && member.payments.length === 0) return null;
  return { totalDA: price, leftDA: situation.debt, months: null, startedDue: true };
}

/** Same words as the card: nothing left is paid, something paid is partial. */
export function moneyStatus(money: MemberMoney): "paid" | "partial" | "unpaid" {
  return money.leftDA === 0 ? "paid" : money.paidDA > 0 ? "partial" : "unpaid";
}

/**
 * Plans longer than the current one, priced as the ERP will record them. `groups` are the
 * swimmer's groups, as the payments route reads them. `settleFirst` lists the unpaid months the
 * ERP wants settled before any change.
 */
export function buildMemberUpgrade(
  member: MoneyMember & { groups: Array<{ id: string; level: string; active: boolean }> },
  now: Date = new Date()
): MemberUpgrade {
  const none: MemberUpgrade = { currentMonths: null, settleFirst: [], options: [] };
  const assigned = getMemberPaymentSituation(member, now).isAssigned;
  const months = isStarterFormula(member.duration, member.formula)
    ? 1
    : Number(/^(\d+)m$/i.exec(member.duration ?? "")?.[1] ?? 0);
  if (!assigned || !months || isApnea(member.category) || !(Number(member.priceDA) > 0)) return none;

  return {
    currentMonths: months,
    settleFirst: upgradeCredit(member, now).owed.map((c) => c.monthKey),
    options: getFormulaUpgradeOptions(member, now)
      .filter((o) => o.nominalMonths > months && o.totalPriceDA > 0)
      .map((o) => ({
        duration: o.targetDuration,
        tier: getCardTier(o.targetFormula, o.targetDuration, true).tierId,
        months: o.nominalMonths,
        totalDA: o.totalPriceDA,
        paidDA: Math.min(o.currentPaidDA, o.totalPriceDA),
        leftDA: o.complementDA,
        savingDA: o.savingsDA,
      })),
  };
}

export const memberRequestSelect = {
  id: true,
  kind: true,
  method: true,
  amountDA: true,
  targetDuration: true,
  status: true,
  note: true,
  decisionNote: true,
  createdAt: true,
  decidedAt: true,
} as const;

export function toMemberRequest(row: {
  id: string;
  kind: string;
  method: string | null;
  amountDA: number;
  targetDuration: string | null;
  status: string;
  note: string | null;
  decisionNote: string | null;
  createdAt: Date;
  decidedAt: Date | null;
}): MemberRequest {
  return {
    ...row,
    kind: row.kind as MemberRequest["kind"],
    status: row.status as MemberRequest["status"],
    createdAt: row.createdAt.toISOString(),
    decidedAt: row.decidedAt?.toISOString() ?? null,
  };
}

/**
 * True once the ERP really holds what was asked: the longer plan is on the swimmer, or money came
 * in since the request (or nothing is left to pay, when staff recorded it before the request).
 */
export function isMemberRequestApplied(
  request: { kind: string; targetDuration: string | null; createdAt: Date },
  member: Omit<MoneyMember, "payments"> & { payments: Array<PaymentRow & { createdAt: Date }> },
  now: Date = new Date()
): boolean {
  if (request.kind === "upgrade") return Boolean(request.targetDuration) && member.duration === request.targetDuration;
  if (member.payments.some((p) => p.amount > 0 && p.createdAt >= request.createdAt)) return true;
  return buildMemberMoney(member, now)?.leftDA === 0;
}
