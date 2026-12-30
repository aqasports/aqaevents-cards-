import React, { useCallback, useMemo, useState } from "react";
import { FlatList, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { AQA_PEDAGOGICAL_STAGES, getStageLabel } from "../../src/assets/badges";
import {
  AqaBadgeImage,
  AqaButton,
  AqaChips,
  AqaEmpty,
  AqaScreen,
  AqaSearch,
  AqaStrokeLanes,
  AqaTag,
  Txt,
} from "../../src/components/AqaUi";
import { AqaScopeLine, AqaTabHeader } from "../../src/components/TabHeader";
import type { CoachBootstrapPayload } from "../../src/contract";
import { useCoachStore } from "../../src/state/CoachStore";
import { formatCategory, formatRate } from "../../src/i18n/format";
import type { SupportedLocale } from "../../src/i18n/translations";
import { AqaTokens, aqaColors as C } from "../../src/theme/tokens";

export default function SuiviTechHubScreen() {
  const router = useRouter();
  const { shown, isRefreshing, refreshWorkspace, locale, t } =
    useCoachStore();

  const [selectedStage, setSelectedStage] = useState<string>("ALL");
  const [selectedCategory, setSelectedCategory] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState<string>("");

  const swimmers = shown.swimmers;

  const stageCounts = useMemo(() => {
    const counts: Record<string, number> = { ALL: swimmers.length };
    for (const st of AQA_PEDAGOGICAL_STAGES) {
      counts[st.key] = 0;
    }
    for (const s of swimmers) {
      const k = s.stageKey || "basics";
      counts[k] = (counts[k] ?? 0) + 1;
    }
    return counts;
  }, [swimmers]);

  const categories = useMemo(() => {
    const cats = Array.from(
      new Set(
        swimmers.map((s) => s.category.trim().toUpperCase()).filter(Boolean)
      )
    );
    return ["ALL", ...cats];
  }, [swimmers]);

  const filteredSwimmers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return swimmers.filter((s) => {
      const stageMatch =
        selectedStage === "ALL" || s.stageKey === selectedStage;
      const catMatch =
        selectedCategory === "ALL" ||
        s.category.trim().toUpperCase() === selectedCategory;
      const queryMatch =
        !q ||
        s.fullName.toLowerCase().includes(q) ||
        s.swimId.toLowerCase().includes(q) ||
        s.badgeLabel.toLowerCase().includes(q) ||
        (s.groupName ?? "").toLowerCase().includes(q);
      return stageMatch && catMatch && queryMatch;
    });
  }, [searchQuery, selectedCategory, selectedStage, swimmers]);

  const openFile = useCallback((id: string) => router.push(`/members/${id}`), [router]);
  const openEvaluate = useCallback(
    (id: string) => router.push(`/members/${id}/review`),
    [router]
  );

  // Passed as an element (not a component) so the search field keeps focus while typing.
  const listHeader = (
    <View>
      <AqaSearch value={searchQuery} onChange={setSearchQuery} placeholder={t("common.search")} />

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.stages}
        accessibilityRole="radiogroup"
        accessibilityLabel={t("suivi.stage_filter")}
      >
        {[null, ...AQA_PEDAGOGICAL_STAGES].map((stage) => {
          const key = stage?.key ?? "ALL";
          const active = selectedStage === key;
          const count = stageCounts[key] ?? 0;
          const label = stage ? getStageLabel(stage, locale) : t("suivi.all");
          return (
            <Pressable
              key={key}
              onPress={() => setSelectedStage(active ? "ALL" : key)}
              accessibilityRole="radio"
              accessibilityState={{ checked: active }}
              accessibilityLabel={`${label}, ${t("suivi.swimmers", { count })}`}
              style={({ pressed }) => [styles.stage, active && styles.stageActive, pressed && { opacity: 0.7 }]}
            >
              {stage ? (
                <AqaBadgeImage asset={stage.asset} size={52} />
              ) : (
                <View style={styles.all}>
                  <Txt v="stat">{count}</Txt>
                </View>
              )}
              <Txt v="tiny" color={active ? C.primary : C.text} numberOfLines={1}>
                {label}
              </Txt>
              {stage ? (
                <Txt v="tiny" color={C.textMuted}>
                  {count}
                </Txt>
              ) : null}
            </Pressable>
          );
        })}
      </ScrollView>

      <AqaChips
        label={t("groups.sector_filter")}
        options={categories.map((key) => ({ key, label: key === "ALL" ? t("common.all_sectors") : formatCategory(key, locale) }))}
        value={selectedCategory}
        onChange={setSelectedCategory}
      />
    </View>
  );

  return (
    <AqaScreen>
      <AqaTabHeader
        title={t("nav.suivi")}
        subtitle={t("suivi.count", { shown: filteredSwimmers.length, total: swimmers.length })}
      />
      <AqaScopeLine />
      {/* Virtualized: only the rows on screen are rendered, so a club-wide roster scrolls smoothly. */}
      <FlatList
        data={filteredSwimmers}
        keyExtractor={(member) => member.id}
        renderItem={({ item }) => <SwimmerRow member={item} locale={locale} t={t} onOpenFile={openFile} onEvaluate={openEvaluate} />}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={<AqaEmpty icon="search-outline" text={t("suivi.empty")} />}
        contentContainerStyle={{ paddingBottom: AqaTokens.spacing.xl }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        initialNumToRender={8}
        maxToRenderPerBatch={8}
        windowSize={7}
        // Safe on Android; on iOS it can leave blank rows, so it stays off there.
        removeClippedSubviews={Platform.OS === "android"}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={refreshWorkspace}
            tintColor={C.primary}
            colors={[C.primary]}
            progressBackgroundColor={C.surfaceControl}
          />
        }
      />
    </AqaScreen>
  );
}

type Swimmer = NonNullable<CoachBootstrapPayload["swimmers"]>[number];
type Translate = (key: string, params?: Record<string, string | number>) => string;

/** One swimmer. Memoized so typing in the search box does not re-render every row. */
const SwimmerRow = React.memo(function SwimmerRow({
  member,
  locale,
  t,
  onOpenFile,
  onEvaluate,
}: {
  member: Swimmer;
  locale: SupportedLocale;
  t: Translate;
  onOpenFile: (id: string) => void;
  onEvaluate: (id: string) => void;
}) {
  return (
    <View style={styles.swimmer}>
      <View style={styles.top}>
        <Pressable
          onPress={() => onOpenFile(member.id)}
          accessibilityRole="button"
          accessibilityLabel={`${t("suivi.open_file")}: ${member.fullName}`}
          style={({ pressed }) => [styles.identity, pressed && { opacity: 0.7 }]}
        >
          <AqaBadgeImage asset={member.badgeAsset} size={52} />
          <View style={styles.flex}>
            <Txt v="name">{member.fullName}</Txt>
            <Txt v="meta" color={C.textMuted} numberOfLines={1}>
              {member.groupName || formatCategory(member.category, locale)}
            </Txt>
            <Txt v="meta" color={C.textMuted}>
              {[member.stageLabel, formatRate(member), `${member.totalDistanceMeters} m`].filter((x) => x !== "-").join(" · ")}
            </Txt>
            {member.isNewClient ? <AqaTag label={t("common.new")} tone="primary" /> : null}
          </View>
        </Pressable>
        <AqaButton
          label={t("member.evaluate")}
          accessibilityLabel={`${t("member.evaluate")}: ${member.fullName}`}
          kind="secondary"
          compact
          onPress={() => onEvaluate(member.id)}
        />
      </View>
      <AqaStrokeLanes bars={member.bars} />
    </View>
  );
});

const styles = StyleSheet.create({
  flex: { flex: 1 },
  stages: { gap: 4, paddingHorizontal: 12, paddingTop: 12, paddingBottom: 4 },
  stage: {
    minWidth: 84,
    alignItems: "center",
    padding: 6,
    gap: 2,
    borderRadius: AqaTokens.radii.sm,
    borderWidth: 1,
    borderColor: "transparent",
  },
  stageActive: { backgroundColor: C.surfaceSelected, borderColor: C.primary },
  all: { width: 52, height: 52, alignItems: "center", justifyContent: "center" },
  swimmer: { gap: 10, paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: C.border },
  top: { flexDirection: "row", alignItems: "center", gap: 10 },
  identity: { flex: 1, flexDirection: "row", alignItems: "center", gap: 12 },
});
