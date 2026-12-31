import React, { useState } from "react";
import { ActivityIndicator, Image, ScrollView, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import {
  AqaAmbientBackground,
  AqaErrorBanner,
  AqaIslandButton,
  AqaScreenHeader,
  AqaSegmentedControl,
  Txt,
} from "../src/components/AqaUi";
import { RequestCard } from "../src/components/Money";
import { Rise } from "../src/components/motion";
import { MemberApiError, memberApiClient } from "../src/api/client";
import { swimCardArt, tierName } from "../src/assets/cards";
import { MEMBER_PAYMENT_METHODS, type MemberPaymentMethod, type MemberUpgrade } from "../src/contract";
import { formatAmount } from "../src/i18n/format";
import { ask, toast } from "../src/social";
import { useDetails } from "../src/state/details";
import { useMemberStore } from "../src/state/MemberStore";
import { formatMonths } from "../src/state/money";
import { AqaTokens, aqaColors } from "../src/theme/tokens";

/** Longer plans with their price, less what is already paid. Sends a request: staff changes the plan. */
export default function UpgradeScreen() {
  const { t, activeSwimmer, onProgressPush } = useMemberStore();
  const router = useRouter();
  const { details, error: detailsError, reload } = useDetails();
  const [method, setMethod] = useState<MemberPaymentMethod>("baridi_mob");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const da = (value: number) => t("money.da", { amount: formatAmount(value) });

  const refresh = () => {
    if (activeSwimmer) onProgressPush(activeSwimmer.id);
    void reload();
  };

  const send = async (option: MemberUpgrade["options"][number]) => {
    if (!activeSwimmer) return;
    setError(null);
    const sure = await ask({
      title: t("upgrade.confirm_title", { name: tierName(option.tier) ?? "" }),
      body: t("upgrade.confirm_body", { amount: formatAmount(option.leftDA), method: t(`method.${method}`) }),
      confirm: t("upgrade.ask"),
    });
    if (!sure) return;
    setBusy(option.duration);
    try {
      await memberApiClient.createRequest(activeSwimmer.id, { kind: "upgrade", duration: option.duration, method });
      toast(t("upgrade.sent"));
    } catch (err) {
      setError(t(`errors.${err instanceof MemberApiError ? err.code : "SERVER_ERROR"}`));
    } finally {
      setBusy(null);
      refresh();
    }
  };

  const upgrade = details?.upgrade;
  const pending = details?.requests.find((r) => r.kind === "upgrade" && r.status === "pending");
  const owed = upgrade?.settleFirst ?? [];

  return (
    <AqaAmbientBackground>
      <AqaScreenHeader title={t("upgrade.title")} subtitle={activeSwimmer?.fullName} />
      <ScrollView contentContainerStyle={styles.content}>
        {!details || !upgrade ? (
          detailsError ? (
            <>
              <AqaErrorBanner message={t(`errors.${detailsError}`)} />
              <AqaIslandButton label={t("common.retry")} icon="refresh" secondary onPress={() => void reload()} />
            </>
          ) : (
            <ActivityIndicator size="large" color={aqaColors.primary} style={{ paddingVertical: 32 }} />
          )
        ) : upgrade.options.length === 0 ? (
          <Txt>{t(upgrade.currentMonths ? "upgrade.longest" : "upgrade.none")}</Txt>
        ) : (
          <>
            {pending ? <RequestCard request={pending} onCancelled={refresh} /> : null}
            {owed.length > 0 ? (
              <View style={styles.owed}>
                <Txt v="name">{t("upgrade.settle_first")}</Txt>
                <Txt>{owed.map((m) => formatMonths(t, { from: m, to: m })).join(", ")}</Txt>
                <AqaIslandButton label={t("money.pay")} onPress={() => router.push("/payment")} />
              </View>
            ) : pending ? null : (
              <View style={{ gap: 8 }}>
                <Txt>{t("upgrade.intro")}</Txt>
                <Txt v="label" color={aqaColors.textMuted}>
                  {t("pay.how")}
                </Txt>
                <AqaSegmentedControl
                  values={MEMBER_PAYMENT_METHODS}
                  labels={MEMBER_PAYMENT_METHODS.map((m) => t(`method.${m}`))}
                  selectedValue={method}
                  onValueChanged={setMethod}
                />
              </View>
            )}
            {error ? <AqaErrorBanner message={error} /> : null}

            {upgrade.options.map((o, i) => (
              <Rise key={o.duration} index={i} style={styles.option}>
                <View style={styles.optionTop}>
                  <Image source={swimCardArt(o.tier).front} style={styles.thumb} accessible={false} />
                  <View style={{ flex: 1 }}>
                    <Txt v="screen" accessibilityRole="header">
                      {tierName(o.tier)}
                    </Txt>
                    <Txt v="meta" color={aqaColors.textMuted}>
                      {t("upgrade.months", { count: o.months })}
                    </Txt>
                  </View>
                </View>
                <View>
                  {[
                    [t("upgrade.price"), da(o.totalDA), aqaColors.text],
                    [t("money.already_paid"), da(o.paidDA), aqaColors.success],
                    ...(o.savingDA > 0 ? [[t("upgrade.saving"), da(o.savingDA), aqaColors.success]] : []),
                  ].map(([label, value, color]) => (
                    <View key={label} style={styles.line} accessible accessibilityLabel={`${label}: ${value}`}>
                      <Txt color={aqaColors.textMuted} style={{ flexShrink: 1 }}>
                        {label}
                      </Txt>
                      <Txt v="name" color={color}>
                        {value}
                      </Txt>
                    </View>
                  ))}
                  <View style={styles.line} accessible accessibilityLabel={`${t("money.left")}: ${da(o.leftDA)}`}>
                    <Txt v="name">{t("money.left")}</Txt>
                    <Txt v="stat">{da(o.leftDA)}</Txt>
                  </View>
                </View>
                {pending || owed.length > 0 ? null : (
                  <AqaIslandButton
                    label={t("upgrade.ask")}
                    loading={busy === o.duration}
                    disabled={busy !== null && busy !== o.duration}
                    onPress={() => void send(o)}
                  />
                )}
              </Rise>
            ))}
          </>
        )}
      </ScrollView>
    </AqaAmbientBackground>
  );
}

const styles = StyleSheet.create({
  content: { padding: AqaTokens.spacing.md, paddingBottom: AqaTokens.spacing.xl * 2, gap: 16 },
  owed: { gap: 10, padding: 14, borderRadius: 8, borderWidth: 1, borderColor: aqaColors.warning, backgroundColor: aqaColors.statusWarningSoft },
  option: { gap: 12, padding: 14, borderRadius: 8, borderWidth: 1, borderColor: aqaColors.border, backgroundColor: aqaColors.surface },
  optionTop: { flexDirection: "row", alignItems: "center", gap: 14 },
  thumb: { width: 118, height: 69, borderRadius: 5 },
  line: {
    minHeight: 40,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
    borderBottomWidth: 1,
    borderBottomColor: aqaColors.border,
  },
});
