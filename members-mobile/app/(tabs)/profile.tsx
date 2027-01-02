import React, { useState } from "react";
import {
  Image,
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
  AqaLogoMark,
  LanguageSwitcherPill,
} from "../../src/components/AqaUi";
import { resolveMediaUrl } from "../../src/api/client";
import { ask } from "../../src/social";
import { useMemberStore } from "../../src/state/MemberStore";
import { AqaTokens, aqaColors, aqaFonts } from "../../src/theme/tokens";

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

  const confirmSignOut = async () => {
    const yes = await ask({
      title: t("account.sign_out"),
      body: t("account.sign_out_confirm"),
      confirm: t("account.sign_out"),
      danger: true,
    });
    if (yes) await signOut();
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
            progressBackgroundColor={aqaColors.surface}
          />
        }
      >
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
                    {active ? <View style={styles.activeBar} /> : null}
                    {swimmer.photoUrl ? (
                      <Image
                        source={{ uri: resolveMediaUrl(swimmer.photoUrl) }}
                        style={styles.photo}
                        accessibilityIgnoresInvertColors
                      />
                    ) : null}
                    <View style={{ flex: 1 }}>
                      <Text style={styles.swimmerName} numberOfLines={1}>
                        {swimmer.fullName}
                      </Text>
                      <Text style={[styles.swimmerMeta, active && { color: aqaColors.accent }]} numberOfLines={1}>
                        {swimmer.swimId}
                      </Text>
                    </View>
                    <Ionicons
                      name={active ? "checkmark-circle" : "ellipse-outline"}
                      size={AqaTokens.icon.lg}
                      color={active ? aqaColors.accent : aqaColors.textLight}
                      accessible={false}
                    />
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
              <View style={styles.rowIcon}>
                <Ionicons name="notifications-outline" size={AqaTokens.icon.md} color={aqaColors.accent} accessible={false} />
              </View>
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
                trackColor={{ false: aqaColors.surfaceControl, true: aqaColors.primaryPressed }}
                thumbColor={pushEnabled ? aqaColors.textPrimary : aqaColors.textMuted}
              />
            </View>
            <Text
              style={[styles.stateText, pushState === "denied" || pushState === "error" ? styles.warnText : null]}
              accessibilityLiveRegion="polite"
            >
              {pushStateText}
            </Text>
          </AqaDoubleBezelCard>
        ) : null}

        {account ? (
          <AqaDoubleBezelCard style={styles.card}>
            <Text style={styles.cardTitle}>{t("password.label")}</Text>
            <Text style={styles.cardHint}>{t("password.intro", { number: activeSwimmer?.swimId ?? "" })}</Text>
            <AqaIslandButton
              label={t(account.hasPassword ? "password.change" : "password.choose")}
              icon="key-outline"
              secondary
              onPress={() => router.push("/password")}
              style={styles.cardAction}
            />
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
          <View style={styles.aboutRow}>
            <AqaLogoMark height={40} />
            <View style={{ flex: 1 }}>
              <Text style={styles.aboutName}>{t("app.title")}</Text>
              <Text style={styles.cardHint}>{t("common.version", { version })}</Text>
            </View>
          </View>
          {account?.phone ? (
            <View style={styles.phoneRow}>
              <Ionicons name="call-outline" size={AqaTokens.icon.sm} color={aqaColors.textMuted} accessible={false} />
              <Text style={styles.phoneText}>{t("account.phone", { phone: formatPhone(account.phone) })}</Text>
            </View>
          ) : null}
        </AqaDoubleBezelCard>

        {account ? (
          <AqaIslandButton
            label={t("account.sign_out")}
            icon="log-out-outline"
            danger
            onPress={confirmSignOut}
            style={styles.signOut}
          />
        ) : null}
      </ScrollView>
    </AqaAmbientBackground>
  );
}

const F = aqaFonts;

const styles = StyleSheet.create({
  content: {
    padding: AqaTokens.spacing.md,
    paddingBottom: AqaTokens.spacing.xl,
  },
  card: {
    marginTop: AqaTokens.spacing.sm,
  },
  cardTitle: {
    color: aqaColors.textPrimary,
    fontFamily: F.displayHeavy,
    fontSize: AqaTokens.fontSize.title + 1,
    letterSpacing: AqaTokens.letterSpacing.title,
    textTransform: "uppercase",
  },
  cardHint: {
    color: aqaColors.textMuted,
    fontFamily: F.body,
    fontSize: AqaTokens.fontSize.label + 1,
    lineHeight: 20,
    marginTop: 2,
  },
  cardAction: {
    marginTop: AqaTokens.spacing.sm,
  },
  list: {
    marginTop: AqaTokens.spacing.sm,
    gap: AqaTokens.touch.gap,
  },
  photo: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: aqaColors.surface,
  },
  swimmerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: AqaTokens.spacing.sm,
    minHeight: AqaTokens.touch.min + 12,
    paddingHorizontal: AqaTokens.spacing.sm,
    paddingVertical: 8,
    borderRadius: AqaTokens.radii.sm,
    borderWidth: 1,
    borderColor: aqaColors.borderSubtle,
    backgroundColor: aqaColors.surfaceSunken,
    overflow: "hidden",
  },
  swimmerRowActive: {
    borderColor: aqaColors.borderAccent,
    backgroundColor: aqaColors.surfaceSelected,
  },
  activeBar: {
    position: "absolute",
    start: 0,
    top: 0,
    bottom: 0,
    width: 3,
    backgroundColor: aqaColors.accent,
  },
  swimmerName: {
    color: aqaColors.textPrimary,
    fontFamily: F.display,
    fontSize: AqaTokens.fontSize.title,
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  swimmerMeta: {
    color: aqaColors.textMuted,
    fontFamily: F.displaySemi,
    fontSize: AqaTokens.fontSize.label,
    letterSpacing: AqaTokens.letterSpacing.label,
    marginTop: 1,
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
  rowIcon: {
    width: 40,
    height: 40,
    borderRadius: AqaTokens.radii.sm,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: aqaColors.accentTint,
  },
  stateText: {
    color: aqaColors.textMuted,
    fontFamily: F.body,
    fontSize: AqaTokens.fontSize.label,
    lineHeight: 19,
    marginTop: AqaTokens.spacing.xs,
  },
  warnText: {
    color: aqaColors.warning,
  },
  aboutRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: AqaTokens.spacing.sm,
    marginTop: AqaTokens.spacing.sm,
  },
  aboutName: {
    color: aqaColors.textPrimary,
    fontFamily: F.display,
    fontSize: AqaTokens.fontSize.title,
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  phoneRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: AqaTokens.spacing.xs,
    marginTop: AqaTokens.spacing.sm,
    paddingTop: AqaTokens.spacing.sm,
    borderTopWidth: 1,
    borderTopColor: aqaColors.borderSubtle,
  },
  phoneText: {
    color: aqaColors.textPrimary,
    fontFamily: F.bodyMedium,
    fontSize: AqaTokens.fontSize.body,
    fontVariant: ["tabular-nums"],
  },
  signOut: {
    marginTop: AqaTokens.spacing.lg,
  },
});
