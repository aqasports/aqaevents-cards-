import React from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import {
  AQA_OFFICIAL_BADGES,
  AQA_PEDAGOGICAL_STAGES,
  getBadgeLabel,
  getStageLabel,
} from "../src/assets/badges";
import { AqaBadgeImage, AqaScreen, AqaScreenHeader, AqaSection, Txt } from "../src/components/AqaUi";
import { useCoachStore } from "../src/state/CoachStore";
import { AqaTokens, aqaColors as C } from "../src/theme/tokens";

export default function TeachingSupportScreen() {
  const { locale, t } = useCoachStore();

  return (
    <AqaScreen>
      <AqaScreenHeader title={t("profile.support_title")} />

      <ScrollView contentContainerStyle={{ paddingBottom: AqaTokens.spacing.xl }}>
        <AqaSection title={t("guide.method_title")}>
          {/* The same two colours as the progress bars. */}
          <View style={styles.scale}>
            <View style={styles.zone}>
              <View style={[styles.bar, { backgroundColor: C.primary }]} />
              <Txt v="stat" color={C.primary}>
                0 - 100%
              </Txt>
              <Txt>{t("guide.zone_tech")}</Txt>
            </View>
            <View style={styles.zone}>
              <View style={[styles.bar, { backgroundColor: C.text }]} />
              <Txt v="stat">100 - 200%</Txt>
              <Txt>{t("guide.zone_elite")}</Txt>
            </View>
          </View>
        </AqaSection>

        <AqaSection title={t("guide.stages_title")}>
          <View style={styles.grid}>
            {AQA_PEDAGOGICAL_STAGES.map((stage) => (
              <View key={stage.key} style={styles.cell}>
                <AqaBadgeImage asset={stage.asset} size={84} />
                <Txt v="strong" style={styles.center}>
                  {getStageLabel(stage, locale)}
                </Txt>
              </View>
            ))}
          </View>
        </AqaSection>

        <AqaSection title={t("guide.badges_title")}>
          <View style={styles.grid}>
            {AQA_OFFICIAL_BADGES.map((badge) => (
              <View key={badge.key} style={styles.cell}>
                <AqaBadgeImage asset={badge.asset} size={84} />
                <Txt v="meta" color={C.textMuted} style={styles.center}>
                  {getBadgeLabel(badge, locale)}
                </Txt>
              </View>
            ))}
          </View>
        </AqaSection>
      </ScrollView>
    </AqaScreen>
  );
}

const styles = StyleSheet.create({
  scale: { flexDirection: "row", gap: 2 },
  zone: { flex: 1, gap: 6, paddingEnd: AqaTokens.spacing.sm },
  bar: { height: 12, marginEnd: -AqaTokens.spacing.sm },
  grid: { flexDirection: "row", flexWrap: "wrap", rowGap: AqaTokens.spacing.md },
  cell: { width: "33.33%", alignItems: "center", gap: 6, paddingHorizontal: 4 },
  center: { textAlign: "center" },
});
