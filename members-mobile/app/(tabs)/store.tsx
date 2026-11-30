import React from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import {
  AqaAmbientBackground,
  AqaChevronStripe,
  AqaDoubleBezelCard,
  AqaScreenTitle,
  type AqaIconName,
} from "../../src/components/AqaUi";
import { useMemberStore } from "../../src/state/MemberStore";
import { AqaTokens, aqaColors, aqaFonts } from "../../src/theme/tokens";

// Generic gear icons only: the store has no catalogue yet, so no product names or prices.
const TEASER_ICONS: AqaIconName[] = ["shirt-outline", "glasses-outline", "bag-handle-outline"];

/**
 * AQA store early access: information only. The store itself is not built yet,
 * so this screen has no button and makes no network call.
 */
export default function StoreScreen() {
  const { t } = useMemberStore();
  return (
    <AqaAmbientBackground>
      <ScrollView contentContainerStyle={styles.content}>
        <AqaScreenTitle title={t("nav.store")} />

        <AqaDoubleBezelCard style={styles.card} padding={0}>
          <View style={styles.hero}>
            <AqaChevronStripe width={44} offset={-4} />
            <AqaChevronStripe width={8} offset={52} opacity={0.5} />
            <View style={styles.textColumn}>
              <View style={styles.badge}>
                <Text style={styles.badgeText}>{t("store.badge")}</Text>
              </View>
              <Text style={styles.heroTitle} accessibilityRole="header">
                {t("store.title")}
              </Text>
              <Text style={styles.body}>{t("store.body")}</Text>
            </View>
          </View>
          <View style={styles.noteRow}>
            <Ionicons
              name="notifications-outline"
              size={AqaTokens.icon.md}
              color={aqaColors.accent}
              importantForAccessibility="no"
            />
            <Text style={styles.note}>{t("store.note")}</Text>
          </View>
        </AqaDoubleBezelCard>

        <View style={styles.teaserRow} importantForAccessibility="no-hide-descendants" accessible={false}>
          {TEASER_ICONS.map((icon) => (
            <View key={icon} style={styles.teaserTile}>
              <Ionicons name={icon} size={30} color={aqaColors.textLight} />
              <View style={styles.teaserLock}>
                <Ionicons name="lock-closed" size={12} color={aqaColors.textLight} />
              </View>
              <Text style={styles.teaserText} numberOfLines={2}>
                {t("common.coming_soon")}
              </Text>
            </View>
          ))}
        </View>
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
  hero: {
    minHeight: 220,
    padding: AqaTokens.spacing.md,
    overflow: "hidden",
  },
  // Keeps the copy clear of the diagonal stripes on the end side.
  textColumn: {
    maxWidth: "70%",
    gap: AqaTokens.spacing.xs,
  },
  badge: {
    alignSelf: "flex-start",
    backgroundColor: aqaColors.accent,
    borderRadius: AqaTokens.radii.xs,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  badgeText: {
    color: aqaColors.onPrimary,
    fontFamily: F.display,
    fontSize: AqaTokens.fontSize.caption,
    letterSpacing: AqaTokens.letterSpacing.label,
    textTransform: "uppercase",
  },
  heroTitle: {
    color: aqaColors.textPrimary,
    fontFamily: F.displayHeavy,
    fontSize: AqaTokens.fontSize.hero + 4,
    lineHeight: AqaTokens.fontSize.hero + 4,
    letterSpacing: 0.4,
    textTransform: "uppercase",
    marginTop: AqaTokens.spacing.xxs,
  },
  body: {
    color: aqaColors.textMuted,
    fontFamily: F.bodyMedium,
    fontSize: AqaTokens.fontSize.body,
    lineHeight: 22,
  },
  noteRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: AqaTokens.spacing.xs,
    padding: AqaTokens.spacing.md,
    borderTopWidth: 1,
    borderTopColor: aqaColors.borderSubtle,
    backgroundColor: aqaColors.surfaceSunken,
  },
  note: {
    flex: 1,
    color: aqaColors.textPrimary,
    fontFamily: F.body,
    fontSize: AqaTokens.fontSize.body,
    lineHeight: 21,
  },
  teaserRow: {
    flexDirection: "row",
    gap: AqaTokens.spacing.xs,
    marginTop: AqaTokens.spacing.md,
  },
  teaserTile: {
    flex: 1,
    aspectRatio: 0.9,
    alignItems: "center",
    justifyContent: "center",
    gap: AqaTokens.spacing.xs,
    backgroundColor: aqaColors.surface,
    borderWidth: 1,
    borderColor: aqaColors.borderSubtle,
    borderRadius: AqaTokens.radii.md,
  },
  teaserLock: {
    position: "absolute",
    top: 8,
    end: 8,
  },
  teaserText: {
    color: aqaColors.textLight,
    fontFamily: F.display,
    fontSize: AqaTokens.fontSize.caption,
    letterSpacing: 0.8,
    textTransform: "uppercase",
    textAlign: "center",
    paddingHorizontal: 4,
  },
});
