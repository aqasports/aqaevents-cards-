import React, { useMemo, useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import {
  AqaButton,
  AqaChips,
  AqaEmpty,
  AqaRow,
  AqaScreen,
  AqaSearch,
  AqaTag,
  Txt,
} from "../../src/components/AqaUi";
import { AqaScopeLine, AqaTabHeader } from "../../src/components/TabHeader";
import { useCoachStore } from "../../src/state/CoachStore";
import { formatCategory, formatTimeRange } from "../../src/i18n/format";
import { AqaTokens, aqaColors as C } from "../../src/theme/tokens";

export default function GroupsScreen() {
  const router = useRouter();
  const { shown, isRefreshing, refreshWorkspace, t, locale } = useCoachStore();

  const [selectedCategory, setSelectedCategory] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState<string>("");

  const groups = shown.groups;

  const categories = useMemo(() => {
    const dynamicCats = Array.from(
      new Set(
        groups.map((g) => g.category.trim().toUpperCase()).filter(Boolean)
      )
    );
    return ["ALL", ...dynamicCats];
  }, [groups]);

  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return groups.filter((g) => {
      const catMatch =
        selectedCategory === "ALL" ||
        g.category.trim().toUpperCase() === selectedCategory;
      const queryMatch =
        !q ||
        g.name.toLowerCase().includes(q) ||
        g.pool.toLowerCase().includes(q) ||
        g.category.toLowerCase().includes(q) ||
        g.level.toLowerCase().includes(q);
      return catMatch && queryMatch;
    });
  }, [groups, searchQuery, selectedCategory]);

  const totalSwimmers = useMemo(
    () =>
      filteredGroups.reduce(
        (acc, g) => acc + (g.activeMembersCount || g.memberCount || 0),
        0
      ),
    [filteredGroups]
  );

  return (
    <AqaScreen>
      <AqaTabHeader
        title={t("nav.groups")}
        subtitle={
          filteredGroups.length === 1
            ? t("groups.summary_one", { swimmers: totalSwimmers })
            : t("groups.summary", { groups: filteredGroups.length, swimmers: totalSwimmers })
        }
      />
      <AqaScopeLine />
      <ScrollView
        contentContainerStyle={{ paddingBottom: AqaTokens.spacing.xl }}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={refreshWorkspace}
            tintColor={C.primary}
            colors={[C.primary]}
            progressBackgroundColor={C.surfaceControl}
          />
        }
      >
        <AqaSearch value={searchQuery} onChange={setSearchQuery} placeholder={t("groups.search_hint")} />
        <AqaChips
          label={t("groups.sector_filter")}
          options={categories.map((key) => ({ key, label: key === "ALL" ? t("common.all_sectors") : formatCategory(key, locale) }))}
          value={selectedCategory}
          onChange={setSelectedCategory}
        />

        {filteredGroups.map((group) => {
          const count = group.activeMembersCount || group.memberCount || 0;
          const cap = group.capacity || 20;
          return (
            <AqaRow
              key={group.id}
              onPress={() => router.push(`/groups/${group.id}`)}
              accessibilityLabel={`${group.name}, ${formatCategory(group.category, locale)}, ${count} / ${cap}`}
              accessibilityHint={t("groups.open_hint")}
            >
              <View style={styles.main}>
                <Txt v="name">{group.name}</Txt>
                <Txt v="meta">
                  {(group.scheduleDays || []).join(", ")} · {formatTimeRange(group.startTime, group.endTime)}
                </Txt>
                <Txt v="meta" color={C.textMuted}>
                  {[formatCategory(group.category, locale), group.level, group.pool].filter(Boolean).join(" · ")}
                </Txt>
                {group.isViewOnly ? <AqaTag label={t("common.view_only")} /> : null}
              </View>
              {/* Amber from 90% full. */}
              <View style={[styles.count, { direction: "ltr" }]}>
                <Txt v="stat" color={count / cap >= 0.9 ? C.warning : C.text} style={styles.numbers}>
                  {count}
                </Txt>
                <Txt v="label" color={C.textMuted} style={styles.numbers}>
                  {`\u2066/ ${cap}\u2069`}
                </Txt>
              </View>
            </AqaRow>
          );
        })}

        {filteredGroups.length === 0 ? (
          <AqaEmpty icon="people-outline" text={t("groups.empty")}>
            {searchQuery || selectedCategory !== "ALL" ? (
              <AqaButton
                kind="secondary"
                label={t("common.clear_filters")}
                onPress={() => {
                  setSearchQuery("");
                  setSelectedCategory("ALL");
                }}
              />
            ) : null}
          </AqaEmpty>
        ) : null}
      </ScrollView>
    </AqaScreen>
  );
}

const styles = StyleSheet.create({
  main: { flex: 1, gap: 1 },
  count: { flexDirection: "row", alignItems: "baseline", gap: 4 },
  numbers: { fontVariant: ["tabular-nums"] },
});
