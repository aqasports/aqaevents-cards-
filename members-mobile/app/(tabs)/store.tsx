import React from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import {
  AqaAmbientBackground,
  AqaDoubleBezelCard,
  AqaSectionHeader,
} from "../../src/components/AqaUi";
import { useMemberStore } from "../../src/state/MemberStore";
import { AqaTokens, aqaColors } from "../../src/theme/tokens";

/**
 * AQA store early access: information only. The store itself is not built yet,
 * so this screen has no button and makes no network call.
 */
export default function StoreScreen() {
  const { t } = useMemberStore();
  return (
    <AqaAmbientBackground>
      <ScrollView contentContainerStyle={styles.content}>
        <AqaSectionHeader title={t("store.title")} />
        <AqaDoubleBezelCard style={styles.card} glowEffect>
          <View style={styles.heroRow}>
            <View style={styles.iconRing} importantForAccessibility="no-hide-descendants">
              <Ionicons
                name="bag-handle"
                size={AqaTokens.icon.lg + 8}
                color={aqaColors.accent}
              />
            </View>
            <View style={styles.badge}>
              <Text style={styles.badgeText}>{t("store.badge")}</Text>
            </View>
          </View>
          <Text style={styles.body}>{t("store.body")}</Text>
          <View style={styles.noteRow}>
            <Ionicons
              name="notifications-outline"
              size={AqaTokens.icon.md}
              color={aqaColors.textMuted}
              importantForAccessibility="no"
            />
            <Text style={styles.note}>{t("store.note")}</Text>
          </View>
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
  heroRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: AqaTokens.spacing.sm,
    marginBottom: AqaTokens.spacing.md,
  },
  iconRing: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: aqaColors.accentTint,
    borderWidth: 1,
    borderColor: aqaColors.borderAccent,
  },
  badge: {
    backgroundColor: aqaColors.statusWarningSoft,
    borderColor: aqaColors.warning,
    borderWidth: 1,
    borderRadius: AqaTokens.radii.pill,
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  badgeText: {
    color: aqaColors.warning,
    fontSize: AqaTokens.fontSize.label,
    fontWeight: "800",
  },
  body: {
    color: aqaColors.textPrimary,
    fontSize: AqaTokens.fontSize.bodyLarge,
    lineHeight: 24,
  },
  noteRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: AqaTokens.spacing.xs,
    marginTop: AqaTokens.spacing.md,
  },
  note: {
    flex: 1,
    color: aqaColors.textMuted,
    fontSize: AqaTokens.fontSize.body,
    lineHeight: 22,
  },
});
