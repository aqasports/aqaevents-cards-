import React, { useState } from "react";
import { StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { AqaIslandButton, Txt } from "./AqaUi";
import { CountUp, FillBar, Rise } from "./motion";
import { MemberApiError, memberApiClient } from "../api/client";
import type { MemberMoney, MemberProgressResponse, MemberRequest } from "../contract";
import { formatAmount, formatLongDate } from "../i18n/format";
import { tierName } from "../assets/cards";
import { ask, toast } from "../social";
import { useMemberStore } from "../state/MemberStore";
import { formatMonths, moneyState } from "../state/money";
import { aqaColors } from "../theme/tokens";

const LOOK = {
  due: { color: aqaColors.dangerText, bg: aqaColors.statusDangerSoft, status: "money.due" },
  pending: { color: aqaColors.warning, bg: aqaColors.statusWarningSoft, status: "money.checking" },
  paid: { color: aqaColors.success, bg: aqaColors.surface, status: "cards.payment_paid" },
} as const;

/** What is paid, what is left and the total. Red until paid, amber while staff checks a payment. */
export function MoneyCard({ progress, onPayPage = false }: { progress: MemberProgressResponse; onPayPage?: boolean }) {
  const { t } = useMemberStore();
  const router = useRouter();
  const state = moneyState(progress);
  const money = progress.money;
  if (!money || state === "none") return null;
  const look = LOOK[state];
  const da = (value: number) => t("money.da", { amount: formatAmount(value) });
  const paid = state === "paid";
  return (
    <View style={[styles.card, { backgroundColor: look.bg, borderColor: paid ? aqaColors.border : look.color }]}>
      <View
        style={{ gap: 12 }}
        accessible
        accessibilityLabel={[
          t(look.status),
          `${t("money.left")}: ${da(money.leftDA)}`,
          `${t("money.paid")}: ${da(money.paidDA)}`,
          `${t("money.total")}: ${da(money.totalDA)}`,
          money.months ? formatMonths(t, money.months) : "",
        ]
          .filter(Boolean)
          .join(". ")}
      >
        <View style={styles.between}>
          <Txt v="heading" style={{ flexShrink: 1 }}>
            {t(paid ? "money.paid" : "money.left")}
          </Txt>
          <Txt v="label" color="#000000" style={[styles.chip, { backgroundColor: look.color }]}>
            {t(look.status)}
          </Txt>
        </View>
        <CountUp v="hero" color={look.color} value={paid ? money.paidDA : money.leftDA} format={da} />
        <FillBar ratio={money.totalDA > 0 ? money.paidDA / money.totalDA : 0} color={aqaColors.success} />
        <View style={styles.between}>
          <View>
            <Txt v="meta" color={aqaColors.textMuted}>
              {t(paid ? "money.left" : "money.paid")}
            </Txt>
            <CountUp v="stat" value={paid ? money.leftDA : money.paidDA} format={da} />
          </View>
          <View style={{ alignItems: "flex-end" }}>
            <Txt v="meta" color={aqaColors.textMuted}>
              {t("money.total")}
            </Txt>
            <Txt v="stat">{da(money.totalDA)}</Txt>
          </View>
        </View>
        {money.months ? (
          <Txt v="meta" color={aqaColors.textMuted}>
            {formatMonths(t, money.months)}
          </Txt>
        ) : null}
      </View>
      {onPayPage ? null : (
        <AqaIslandButton
          label={t(state === "due" ? "money.pay" : "money.see_payments")}
          icon={state === "due" ? "wallet-outline" : undefined}
          secondary={state !== "due"}
          onPress={() => router.push("/payment")}
        />
      )}
    </View>
  );
}

/** Every payment recorded by the club, newest first. */
export function PaymentHistory({ money }: { money: MemberMoney }) {
  const { t } = useMemberStore();
  return (
    <View>
      <View style={[styles.between, { paddingBottom: 8 }]}>
        <Txt v="heading" accessibilityRole="header">
          {t("money.history")}
        </Txt>
        {money.payments.length > 1 ? (
          <Txt v="meta" color={aqaColors.textMuted}>
            {t("money.all_paid", { amount: formatAmount(money.allPaidDA) })}
          </Txt>
        ) : null}
      </View>
      {money.payments.length === 0 ? <Txt color={aqaColors.textMuted}>{t("money.no_payment")}</Txt> : null}
      {money.payments.map((p, i) => (
        <Rise key={p.id} index={i} style={styles.row}>
          <View style={{ flex: 1 }}>
            <Txt v="name">{formatLongDate(t, p.date, "year")}</Txt>
            {METHODS.has(p.method) ? (
              <Txt v="meta" color={aqaColors.textMuted}>
                {t(`method.${p.method}`)}
              </Txt>
            ) : null}
          </View>
          <Txt v="stat">{t("money.da", { amount: formatAmount(p.amountDA) })}</Txt>
        </Rise>
      ))}
    </View>
  );
}
// The ERP's payment methods. Any other value is staff wording and is not shown.
const METHODS = new Set(["cash", "baridi_mob", "virement", "cheque"]);

const STATUS_COLOR = {
  pending: aqaColors.warning,
  approved: aqaColors.success,
  rejected: aqaColors.dangerText,
  cancelled: aqaColors.textMuted,
} as const;

/** A payment or plan request: amber with a cancel button while staff has not answered, then its answer. */
export function RequestCard({ request, onCancelled }: { request: MemberRequest; onCancelled: () => void }) {
  const { t } = useMemberStore();
  const [busy, setBusy] = useState(false);
  const pending = request.status === "pending";
  const plan = { "3m": "silver", "6m": "gold", "9m": "diamond" }[request.targetDuration ?? ""];

  const cancel = async () => {
    if (!(await ask({ title: t("groups.cancel_confirm"), confirm: t("groups.cancel_request"), danger: true }))) return;
    setBusy(true);
    try {
      await memberApiClient.cancelRequest(request.id);
      toast(t("groups.status_cancelled"));
    } catch (err) {
      toast(t(`errors.${err instanceof MemberApiError ? err.code : "SERVER_ERROR"}`), "bad");
    } finally {
      setBusy(false);
      onCancelled();
    }
  };

  return (
    <View style={[styles.request, pending && { borderColor: aqaColors.warning, backgroundColor: aqaColors.statusWarningSoft }]}>
      <View style={styles.between}>
        <Txt v="name" style={{ flexShrink: 1 }}>
          {request.kind === "upgrade"
            ? t("home.plan", { name: tierName(plan) ?? "" })
            : t("money.da", { amount: formatAmount(request.amountDA) })}
        </Txt>
        <Txt v="label" color={STATUS_COLOR[request.status]}>
          {t(pending && request.kind === "payment" ? "money.checking" : `groups.status_${request.status}`)}
        </Txt>
      </View>
      <Txt v="meta" color={aqaColors.textMuted}>
        {[request.method ? t(`method.${request.method}`) : "", formatLongDate(t, request.createdAt, "year")].filter(Boolean).join(" - ")}
      </Txt>
      {pending ? <Txt v="meta">{t(request.kind === "upgrade" ? "upgrade.wait" : "pay.wait")}</Txt> : null}
      {request.decisionNote ? <Txt selectable>{request.decisionNote}</Txt> : null}
      {pending ? <AqaIslandButton label={t("groups.cancel_request")} secondary loading={busy} onPress={() => void cancel()} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: 16, padding: 16, borderRadius: 8, borderWidth: 1 },
  between: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12 },
  chip: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 4, overflow: "hidden" },
  row: {
    minHeight: 60,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderTopWidth: 1,
    borderTopColor: aqaColors.border,
  },
  request: { gap: 8, padding: 14, borderRadius: 8, borderWidth: 1, borderColor: aqaColors.border, backgroundColor: aqaColors.surface },
});
