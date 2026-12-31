import React, { useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Linking, Pressable, ScrollView, StyleSheet, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { Ionicons } from "@expo/vector-icons";
import {
  AqaAmbientBackground,
  AqaErrorBanner,
  AqaIslandButton,
  AqaScreenHeader,
  AqaTextField,
  Txt,
  type AqaIconName,
} from "../src/components/AqaUi";
import { MoneyCard, PaymentHistory, RequestCard } from "../src/components/Money";
import { MemberApiError, memberApiClient } from "../src/api/client";
import { MEMBER_PAYMENT_METHODS, type MemberPaymentMethod } from "../src/contract";
import { formatAmount } from "../src/i18n/format";
import { ask, toast } from "../src/social";
import { useDetails } from "../src/state/details";
import { useMemberStore } from "../src/state/MemberStore";
import { moneyState } from "../src/state/money";
import { AqaTokens, aqaColors } from "../src/theme/tokens";

const ICONS: Record<MemberPaymentMethod, AqaIconName> = { baridi_mob: "phone-portrait-outline", cash: "cash-outline" };

/**
 * How to pay, "I have paid", requests and payment history. Sending only tells the club: the amounts
 * change once staff has recorded the money.
 */
export default function PaymentScreen() {
  const { t, activeSwimmer, progress, onProgressPush } = useMemberStore();
  const { details, error: detailsError, reload } = useDetails();
  const [method, setMethod] = useState<MemberPaymentMethod>("baridi_mob");
  const [typed, setTyped] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const money = progress?.money;
  const state = progress ? moneyState(progress) : "none";
  const left = money?.leftDA ?? 0;
  const amount = typed === null ? left : Number(typed);
  // The swimmer's data brings the pending ones at once; the rest of the page brings the answers.
  const pending = progress?.pendingRequests ?? [];
  const answered = (details?.requests ?? []).filter((r) => r.status !== "pending");

  const refresh = () => {
    if (activeSwimmer) onProgressPush(activeSwimmer.id);
    void reload();
  };

  const openWhatsApp = () => {
    if (!details || !activeSwimmer) return;
    const text = t("pay.whatsapp_text", { name: activeSwimmer.fullName, code: activeSwimmer.swimId });
    Linking.openURL(`https://wa.me/${details.whatsapp}?text=${encodeURIComponent(text)}`).catch(() =>
      toast(t("pay.whatsapp_failed", { phone: `+${details.whatsapp}` }), "bad")
    );
  };

  const send = async () => {
    if (!activeSwimmer) return;
    if (!Number.isInteger(amount) || amount < 1 || amount > left) {
      setError(t("pay.amount_wrong", { amount: formatAmount(left) }));
      return;
    }
    setError(null);
    const sure = await ask({
      title: t("pay.confirm_title", { amount: formatAmount(amount) }),
      body: t("pay.confirm_body", { method: t(`method.${method}`) }),
      confirm: t("pay.i_paid"),
    });
    if (!sure) return;
    setSending(true);
    try {
      await memberApiClient.createRequest(activeSwimmer.id, { kind: "payment", method, amountDA: amount });
      setTyped(null);
      toast(t("pay.sent"));
    } catch (err) {
      setError(t(`errors.${err instanceof MemberApiError ? err.code : "SERVER_ERROR"}`));
    } finally {
      setSending(false);
      refresh();
    }
  };

  return (
    <AqaAmbientBackground>
      <AqaScreenHeader title={t("pay.title")} subtitle={activeSwimmer?.fullName} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {!progress ? (
            <ActivityIndicator size="large" color={aqaColors.primary} style={{ paddingVertical: 32 }} />
          ) : state === "none" ? (
            <Txt>{t("pay.no_amount")}</Txt>
          ) : (
            <MoneyCard progress={progress} onPayPage />
          )}

          {pending.map((r) => (
            <RequestCard key={r.id} request={r} onCancelled={refresh} />
          ))}

          {state === "due" ? (
            <View style={{ gap: 12 }}>
              <Txt v="heading" accessibilityRole="header">
                {t("pay.how")}
              </Txt>
              <View style={{ gap: 8 }} accessibilityRole="radiogroup">
                {MEMBER_PAYMENT_METHODS.map((m) => {
                  const on = m === method;
                  return (
                    <Pressable
                      key={m}
                      onPress={() => setMethod(m)}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: on }}
                      android_ripple={{ color: aqaColors.rippleLight }}
                      style={[styles.method, on && styles.methodOn]}
                    >
                      <Ionicons name={ICONS[m]} size={24} color={on ? aqaColors.primary : aqaColors.textMuted} accessible={false} />
                      <View style={{ flex: 1 }}>
                        <Txt v="name">{t(`method.${m}`)}</Txt>
                        <Txt v="meta" color={aqaColors.textMuted}>
                          {t(`pay.${m}_hint`)}
                        </Txt>
                      </View>
                      <Ionicons
                        name={on ? "radio-button-on" : "radio-button-off"}
                        size={22}
                        color={on ? aqaColors.primary : aqaColors.textMuted}
                        accessible={false}
                      />
                    </Pressable>
                  );
                })}
              </View>

              {method !== "baridi_mob" ? null : details?.rip ? (
                <View style={styles.rip}>
                  <Txt v="label" color={aqaColors.textMuted}>
                    {t("pay.rip")}
                  </Txt>
                  <Txt v="stat" selectable style={{ writingDirection: "ltr" }}>
                    {details.rip}
                  </Txt>
                  <AqaIslandButton
                    label={t("pay.copy_rip")}
                    icon="copy-outline"
                    secondary
                    onPress={() =>
                      void Clipboard.setStringAsync(details.rip ?? "").then(
                        () => toast(t("pay.copied")),
                        () => toast(t("pay.copy_failed"), "bad")
                      )
                    }
                  />
                </View>
              ) : details ? (
                <Txt color={aqaColors.warning}>{t("pay.no_rip")}</Txt>
              ) : detailsError ? (
                <>
                  <AqaErrorBanner message={t(`errors.${detailsError}`)} />
                  <AqaIslandButton label={t("common.retry")} icon="refresh" secondary onPress={() => void reload()} />
                </>
              ) : (
                <Txt color={aqaColors.textMuted}>{t("common.loading")}</Txt>
              )}

              <AqaTextField
                nativeID="payAmount"
                label={t("pay.amount")}
                value={typed ?? String(left)}
                onChangeText={(v) => setTyped(v.replace(/[^0-9]/g, "").slice(0, 7))}
                keyboardType="number-pad"
                invalid={Boolean(error)}
              />
              {error ? <AqaErrorBanner message={error} /> : null}
              <AqaIslandButton label={t("pay.i_paid")} icon="checkmark-circle-outline" loading={sending} onPress={() => void send()} />
              <Txt v="meta" color={aqaColors.textMuted}>
                {t("pay.after")}
              </Txt>
            </View>
          ) : null}

          {details && (state === "due" || state === "pending") ? (
            <AqaIslandButton
              label={t(state === "pending" ? "pay.send_receipt" : "pay.ask_whatsapp")}
              icon="logo-whatsapp"
              secondary
              onPress={openWhatsApp}
            />
          ) : null}

          {money && state !== "none" ? <PaymentHistory money={money} /> : null}

          {answered.length > 0 ? (
            <View style={{ gap: 8 }}>
              <Txt v="heading" accessibilityRole="header">
                {t("groups.requests_title")}
              </Txt>
              {answered.map((r) => (
                <RequestCard key={r.id} request={r} onCancelled={refresh} />
              ))}
            </View>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </AqaAmbientBackground>
  );
}

const styles = StyleSheet.create({
  content: { padding: AqaTokens.spacing.md, paddingBottom: AqaTokens.spacing.xl * 2, gap: 20 },
  method: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 64,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: aqaColors.border,
    backgroundColor: aqaColors.surface,
  },
  methodOn: { borderColor: aqaColors.primary, backgroundColor: aqaColors.surfaceSelected },
  rip: { gap: 10, padding: 14, borderRadius: 8, backgroundColor: aqaColors.surface },
});
