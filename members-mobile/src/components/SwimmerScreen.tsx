import React from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import {
  AqaAmbientBackground,
  AqaDoubleBezelCard,
  AqaEmptyState,
  AqaErrorBanner,
  AqaIslandButton,
  Txt,
} from "./AqaUi";
import { Rise } from "./motion";
import type { MemberProgressResponse } from "../contract";
import { useMemberStore } from "../state/MemberStore";
import { AqaTokens, aqaColors } from "../theme/tokens";

const GAP = AqaTokens.spacing.md;

/** One chip per swimmer of the family. Nothing to choose with a single swimmer. */
export function SwimmerPicker() {
  const { account, activeSwimmer, setActiveSwimmer } = useMemberStore();
  const swimmers = account?.swimmers ?? [];
  if (swimmers.length < 2) return null;
  return (
    <View style={styles.picker} accessibilityRole="radiogroup">
      {swimmers.map((s) => {
        const on = s.id === activeSwimmer?.id;
        const name = s.firstName || s.fullName;
        return (
          <Pressable
            key={s.id}
            onPress={() => void setActiveSwimmer(s.id)}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            accessibilityLabel={s.fullName}
            style={[styles.chip, on && styles.chipOn]}
          >
            <View style={[styles.initial, on && { backgroundColor: aqaColors.primary }]}>
              <Txt v="label" color={on ? aqaColors.onPrimary : aqaColors.text} maxFontSizeMultiplier={1.2}>
                {name.charAt(0).toUpperCase()}
              </Txt>
            </View>
            <Txt v="name" numberOfLines={1} style={{ flex: 1 }}>
              {name}
            </Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * Frame of Home, Suivi and Cartes: swimmer chips, pull-to-refresh, and the loading, offline, error
 * and "no swimmer" states. `children` draws the screen once the swimmer's data is there.
 */
export function SwimmerScreen({
  children,
  onRefresh,
  showPicker = true,
}: {
  children: (progress: MemberProgressResponse) => React.ReactNode;
  /** Anything else to reload on pull-to-refresh. */
  onRefresh?: () => void;
  showPicker?: boolean;
}) {
  const { t, activeSwimmer, progress, isLoadingProgress, progressError, refreshAll } = useMemberStore();
  const errorText =
    progressError && (progress && progressError === "NETWORK_ERROR" ? t("progress.offline") : t(`errors.${progressError}`));

  return (
    <AqaAmbientBackground>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={isLoadingProgress && Boolean(progress)}
            onRefresh={() => {
              void refreshAll();
              onRefresh?.();
            }}
            tintColor={aqaColors.accent}
            colors={[aqaColors.primary]}
            progressBackgroundColor={aqaColors.surface}
          />
        }
      >
        <View style={styles.top}>
          {showPicker ? <SwimmerPicker /> : null}
          {activeSwimmer && errorText ? <AqaErrorBanner message={errorText} /> : null}
          {!activeSwimmer ? (
            <AqaDoubleBezelCard>
              <AqaEmptyState icon="person-outline" title={t("home.title")} body={t("progress.no_swimmer")} />
            </AqaDoubleBezelCard>
          ) : progress ? null : progressError && !isLoadingProgress ? (
            <AqaIslandButton label={t("common.retry")} icon="refresh" secondary onPress={() => void refreshAll()} />
          ) : (
            <View style={styles.loading} accessible accessibilityLabel={t("common.loading")}>
              <ActivityIndicator size="large" color={aqaColors.primary} />
            </View>
          )}
        </View>
        {activeSwimmer && progress ? (
          <Rise key={activeSwimmer.id} style={styles.body}>
            {children(progress)}
          </Rise>
        ) : null}
      </ScrollView>
    </AqaAmbientBackground>
  );
}

const styles = StyleSheet.create({
  content: { paddingBottom: AqaTokens.spacing.xl },
  top: { paddingHorizontal: GAP, paddingTop: GAP, gap: GAP },
  body: { padding: GAP, gap: GAP },
  loading: { paddingVertical: AqaTokens.spacing.xl, alignItems: "center" },
  picker: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    flexGrow: 1,
    flexBasis: "45%",
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: aqaColors.border,
    backgroundColor: aqaColors.surface,
  },
  chipOn: { borderColor: aqaColors.primary, backgroundColor: aqaColors.surfaceSelected },
  initial: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: aqaColors.border,
  },
});
