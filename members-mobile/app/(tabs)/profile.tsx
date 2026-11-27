import React, { useState } from "react";
import {
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import Constants from "expo-constants";
import {
  AqaAmbientBackground,
  AqaDoubleBezelCard,
  AqaIslandButton,
  AqaSectionHeader,
  LanguageSwitcherPill,
} from "../../src/components/AqaUi";
import { useMemberStore } from "../../src/state/MemberStore";
import { AqaTokens, aqaColors } from "../../src/theme/tokens";

function formatPhone(digits: string): string {
  return digits ? `+${digits}` : "";
}

export default function ProfileScreen() {
  const {
    t,
    account,
    activeSwimmer,
    isRefreshing,
    refreshAccount,
    setActiveSwimmer,
    signOut,
    pushEnabled,
    pushState,
    setPushEnabled,
  } = useMemberStore();
  const router = useRouter();
  const version = Constants.expoConfig?.version ?? "1.0.0";
  const [savingPush, setSavingPush] = useState(false);

  const pushStateText = pushState ? t(`notif.state_${pushState}`) : t("notif.state_off");

  const togglePush = async (next: boolean) => {
    setSavingPush(true);
    try {
      await setPushEnabled(next);
    } finally {
      setSavingPush(false);
    }
  };

  const confirmSignOut = () => {
    Alert.alert(t("account.sign_out"), t("account.sign_out_confirm"), [
      { text: t("common.cancel"), style: "cancel" },
      { text: t("account.sign_out"), style: "destructive", onPress: () => void signOut() },
    ]);
  };

  return (
    <AqaAmbientBackground>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => void refreshAccount()}
            tintColor={aqaColors.accent}
            colors={[aqaColors.primary]}
          />
        }
      >
        <AqaSectionHeader title={t("profile.title")} />

        {account ? (
          <AqaDoubleBezelCard style={styles.card}>
            <Text style={styles.cardTitle}>{t("account.swimmers")}</Text>
            <Text style={styles.cardHint}>{t("account.switch_hint")}</Text>
            <View style={styles.list} accessibilityRole="radiogroup">
              {account.swimmers.map((swimmer) => {
                const active = activeSwimmer?.id === swimmer.id;
                return (
                  <Pressable
                    key={swimmer.id}
                    onPress={() => void setActiveSwimmer(swimmer.id)}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: active }}
                    accessibilityLabel={`${swimmer.fullName}, ${swimmer.swimId}`}
                    android_ripple={{ color: aqaColors.rippleLight }}
                    style={({ pressed }) => [
                      styles.swimmerRow,
                      active && styles.swimmerRowActive,
                      pressed && { opacity: 0.82 },
                    ]}
                  >
                    <Ionicons
                      name={active ? "radio-button-on" : "radio-button-off"}
                      size={AqaTokens.icon.md}
                      color={active ? aqaColors.accent : aqaColors.textMuted}
                      accessible={false}
                    />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.swimmerName} numberOfLines={1}>
                        {swimmer.fullName}
                      </Text>
                      <Text style={styles.swimmerMeta} numberOfLines={1}>
                        {swimmer.swimId}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
            <AqaIslandButton
              label={t("account.add_swimmer")}
              icon="person-add-outline"
              secondary
              onPress={() => router.push("/add-swimmer")}
              style={styles.cardAction}
            />
          </AqaDoubleBezelCard>
        ) : null}

        {account ? (
          <AqaDoubleBezelCard style={styles.card}>
            <View style={styles.switchRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle} nativeID="notifTitle">
                  {t("notif.title")}
                </Text>
                <Text style={styles.cardHint}>{t("notif.hint")}</Text>
              </View>
              <Switch
                value={pushEnabled}
                onValueChange={(next) => void togglePush(next)}
                disabled={savingPush}
                accessibilityLabel={t("notif.title")}
                accessibilityLabelledBy="notifTitle"
                trackColor={{ false: aqaColors.surfaceControl, true: aqaColors.primary }}
                thumbColor={aqaColors.textPrimary}
              />
            </View>
            <Text
              style={[styles.cardHint, pushState === "denied" || pushState === "error" ? styles.warnText : null]}
              accessibilityLiveRegion="polite"
            >
              {pushStateText}
            </Text>
          </AqaDoubleBezelCard>
        ) : null}

        <AqaDoubleBezelCard style={styles.card}>
          <Text style={styles.cardTitle}>{t("common.language")}</Text>
          <Text style={styles.cardHint}>{t("profile.language_hint")}</Text>
          <View style={styles.langRow}>
            <LanguageSwitcherPill />
          </View>
        </AqaDoubleBezelCard>

        <AqaDoubleBezelCard style={styles.card}>
          <Text style={styles.cardTitle}>{t("profile.about")}</Text>
          {account ? (
            <Text style={styles.cardHint}>
              {t("account.phone", { phone: formatPhone(account.phone) })}
            </Text>
          ) : null}
          <Text style={styles.cardHint}>{t("common.version", { version })}</Text>
          {account ? (
            <AqaIslandButton
              label={t("account.sign_out")}
              icon="log-out-outline"
              secondary
              onPress={confirmSignOut}
              style={styles.cardAction}
            />
          ) : null}
        </AqaDoubleBezelCard>
      </ScrollView>
    </AqaAmbientBackground>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: AqaTokens.spacing.md,
  },
  card: {
    marginTop: AqaTokens.spacing.md,
  },
  cardTitle: {
    color: aqaColors.textPrimary,
    fontSize: AqaTokens.fontSize.title,
    fontWeight: "800",
  },
  cardHint: {
    color: aqaColors.textMuted,
    fontSize: AqaTokens.fontSize.body,
    lineHeight: 22,
    marginTop: AqaTokens.spacing.xxs,
  },
  cardAction: {
    marginTop: AqaTokens.spacing.md,
  },
  list: {
    marginTop: AqaTokens.spacing.sm,
    gap: AqaTokens.touch.gap,
  },
  swimmerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: AqaTokens.spacing.sm,
    minHeight: AqaTokens.touch.min + 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: aqaColors.borderSubtle,
    backgroundColor: aqaColors.surfaceSunken,
  },
  swimmerRowActive: {
    borderColor: aqaColors.borderAccent,
    backgroundColor: aqaColors.surfaceSelected,
  },
  swimmerName: {
    color: aqaColors.textPrimary,
    fontSize: AqaTokens.fontSize.body,
    fontWeight: "700",
  },
  swimmerMeta: {
    color: aqaColors.textMuted,
    fontSize: AqaTokens.fontSize.caption,
    marginTop: 2,
  },
  langRow: {
    flexDirection: "row",
    marginTop: AqaTokens.spacing.sm,
  },
  switchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: AqaTokens.spacing.sm,
    minHeight: AqaTokens.touch.min,
  },
  warnText: {
    color: aqaColors.warning,
  },
});
