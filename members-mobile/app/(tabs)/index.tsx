import React from "react";
import {
  ActivityIndicator,
  Image,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import {
  AqaAmbientBackground,
  AqaDoubleBezelCard,
  AqaEmptyState,
  AqaErrorBanner,
  AqaIslandButton,
  AqaSectionHeader,
  AqaStatTile,
  AqaStrokeBar200,
} from "../../src/components/AqaUi";
import {
  AQA_OFFICIAL_BADGES,
  AQA_PEDAGOGICAL_STAGES,
  getBadgeImageSource,
  getBadgeLabel,
  getStageDescription,
  getStageLabel,
} from "../../src/assets/badges";
import { MEMBER_STROKE_BAR_KEYS, type MemberProgressResponse } from "../../src/contract";
import { formatClock, formatDate, formatGroupSlots } from "../../src/i18n/format";
import { useMemberStore } from "../../src/state/MemberStore";
import { AqaTokens, aqaColors } from "../../src/theme/tokens";

type Translate = (key: string, params?: Record<string, string | number>) => string;

function trimDecimal(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

/** 52.4 -> "52.4 s", 95 -> "1:35". */
function formatSeconds(t: Translate, seconds: number): string {
  if (seconds < 60) return t("unit.seconds", { value: trimDecimal(seconds) });
  const minutes = Math.floor(seconds / 60);
  const rest = seconds - minutes * 60;
  const restText = Number.isInteger(rest) ? String(rest).padStart(2, "0") : rest.toFixed(1).padStart(4, "0");
  return `${minutes}:${restText}`;
}

function formatMeters(t: Translate, meters: number): string {
  return t("unit.meters", { value: Math.round(meters) });
}

function HeaderCard({ progress }: { progress: MemberProgressResponse }) {
  const { t, locale } = useMemberStore();
  const router = useRouter();
  const stage =
    AQA_PEDAGOGICAL_STAGES.find((s) => s.key === progress.stageKey) ?? AQA_PEDAGOGICAL_STAGES[0];

  return (
    <AqaDoubleBezelCard glowEffect style={styles.card}>
      <Text style={styles.swimmerName} accessibilityRole="header">
        {progress.swimmer.fullName}
      </Text>
      <Text style={styles.muted}>{progress.swimmer.swimId}</Text>

      {progress.groups.length === 0 ? (
        <Text style={[styles.muted, styles.spacedTop]}>{t("progress.no_group")}</Text>
      ) : (
        progress.groups.map((group) => (
          <View key={group.id} style={styles.groupRow}>
            <Ionicons name="people-outline" size={AqaTokens.icon.sm} color={aqaColors.accent} accessible={false} />
            <Text style={styles.groupText}>
              {group.name}
              {group.slots.length > 0 ? ` - ${formatGroupSlots(t, group.slots)}` : ""}
            </Text>
          </View>
        ))
      )}
      <AqaIslandButton
        label={t("groups.open_button")}
        icon="swap-horizontal-outline"
        secondary
        compact
        onPress={() => router.push("/groups")}
        style={styles.groupButton}
      />

      <View style={styles.stageRow}>
        <Image
          source={getBadgeImageSource(stage.asset)}
          style={styles.stageImage}
          resizeMode="contain"
          accessible={false}
        />
        <View style={{ flex: 1 }}>
          <Text style={styles.eyebrow}>{t("progress.stage")}</Text>
          <Text style={styles.stageName}>{getStageLabel(stage, locale)}</Text>
          <Text style={styles.body}>{getStageDescription(stage, locale)}</Text>
        </View>
      </View>
    </AqaDoubleBezelCard>
  );
}

function BarsSection({ progress }: { progress: MemberProgressResponse }) {
  const { t } = useMemberStore();
  return (
    <View style={styles.section}>
      <AqaSectionHeader
        title={t("progress.section_bars")}
        subtitle={
          progress.lastReviewAt
            ? t("progress.reviews_count", {
                count: progress.reviewCount,
                date: formatDate(progress.lastReviewAt),
              })
            : undefined
        }
      />
      <View style={styles.barList}>
        {MEMBER_STROKE_BAR_KEYS.map((key) => (
          <AqaStrokeBar200
            key={key}
            barKey={key}
            value={progress.bars[key]}
            isLastTouched={progress.lastTouchedBar === key}
          />
        ))}
      </View>
    </View>
  );
}

function BadgesSection({ progress }: { progress: MemberProgressResponse }) {
  const { t, locale } = useMemberStore();
  const unlocked = new Set(progress.unlockedBadgeKeys);
  const ordered = [...AQA_OFFICIAL_BADGES].sort((a, b) => a.order - b.order);
  const next = ordered.find((b) => !unlocked.has(b.key));

  return (
    <View style={styles.section}>
      <AqaSectionHeader
        title={t("progress.section_badges")}
        subtitle={t("progress.badges_count", { count: unlocked.size, total: ordered.length })}
      />
      <Text style={[styles.body, styles.spacedTop]}>
        {next ? t("progress.next_badge", { name: getBadgeLabel(next, locale) }) : t("progress.all_badges")}
      </Text>
      <View style={styles.badgeGrid}>
        {ordered.map((badge) => {
          const isUnlocked = unlocked.has(badge.key);
          const isCurrent = badge.key === progress.badgeKey;
          const name = getBadgeLabel(badge, locale);
          return (
            <View
              key={badge.key}
              style={[styles.badgeCell, isCurrent && styles.badgeCellCurrent]}
              accessible
              accessibilityLabel={
                isCurrent
                  ? `${t("progress.current_badge")}: ${name}`
                  : t(isUnlocked ? "progress.badge_unlocked" : "progress.badge_locked", { name })
              }
            >
              <Image
                source={getBadgeImageSource(badge.asset)}
                style={[styles.badgeImage, !isUnlocked && styles.badgeImageLocked]}
                resizeMode="contain"
              />
              <Text
                style={[styles.badgeName, !isUnlocked && { color: aqaColors.textLight }]}
                numberOfLines={2}
              >
                {name}
              </Text>
              {!isUnlocked ? (
                <Ionicons name="lock-closed" size={AqaTokens.icon.sm} color={aqaColors.textLight} />
              ) : null}
            </View>
          );
        })}
      </View>
    </View>
  );
}

function AttendanceSection({ progress }: { progress: MemberProgressResponse }) {
  const { t } = useMemberStore();
  const { attendance } = progress;
  return (
    <View style={styles.section}>
      <AqaSectionHeader title={t("progress.section_attendance")} />
      <View style={styles.tileRow}>
        <AqaStatTile
          label={t("progress.attendance_rate")}
          value={attendance.rate === null ? "-" : `${attendance.rate}%`}
          icon="checkmark-done-outline"
        />
        <AqaStatTile
          label={t("progress.sessions_present")}
          value={String(attendance.present)}
          icon="checkmark-circle-outline"
          accentColor={aqaColors.success}
        />
        <AqaStatTile
          label={t("progress.sessions_absent")}
          value={String(attendance.absent)}
          icon="close-circle-outline"
          accentColor={aqaColors.dangerText}
        />
      </View>

      <Text style={[styles.subheading, styles.spacedTop]}>{t("progress.recent_sessions")}</Text>
      {attendance.recent.length === 0 ? (
        <Text style={styles.muted}>{t("progress.no_sessions")}</Text>
      ) : (
        attendance.recent.map((row, idx) => {
          const present = row.status === "present";
          const statusText = present ? t("progress.present") : t("progress.absent");
          return (
            <View
              key={`${row.date}-${row.time}-${idx}`}
              style={styles.sessionRow}
              accessible
              accessibilityLabel={`${formatDate(row.date)} ${row.time}${row.groupName ? `, ${row.groupName}` : ""}, ${statusText}`}
            >
              <View style={{ flex: 1 }}>
                <Text style={styles.sessionDate}>
                  {formatDate(row.date)} {row.time}
                </Text>
                {row.groupName ? <Text style={styles.muted}>{row.groupName}</Text> : null}
              </View>
              <View style={[styles.statusPill, present ? styles.statusPresent : styles.statusAbsent]}>
                <Ionicons
                  name={present ? "checkmark" : "close"}
                  size={AqaTokens.icon.sm}
                  color={present ? aqaColors.success : aqaColors.dangerText}
                />
                <Text style={[styles.statusText, { color: present ? aqaColors.success : aqaColors.dangerText }]}>
                  {statusText}
                </Text>
              </View>
            </View>
          );
        })
      )}
    </View>
  );
}

function RecordsSection({ progress }: { progress: MemberProgressResponse }) {
  const { t } = useMemberStore();
  const r = progress.records;
  const tiles: Array<{ key: string; label: string; value: string }> = [];
  if (r.chrono25mSec !== null) tiles.push({ key: "25", label: t("progress.record_25m"), value: formatSeconds(t, r.chrono25mSec) });
  if (r.chrono50mSec !== null) tiles.push({ key: "50", label: t("progress.record_50m"), value: formatSeconds(t, r.chrono50mSec) });
  if (r.maxDistanceMeters !== null) tiles.push({ key: "dist", label: t("progress.record_distance"), value: formatMeters(t, r.maxDistanceMeters) });
  if (r.totalDistanceMeters > 0) tiles.push({ key: "total", label: t("progress.record_total"), value: formatMeters(t, r.totalDistanceMeters) });
  if (r.apneaStaticSec !== null) tiles.push({ key: "static", label: t("progress.record_static"), value: formatSeconds(t, r.apneaStaticSec) });
  if (r.apneaDynamicMeters !== null) tiles.push({ key: "dynamic", label: t("progress.record_dynamic"), value: formatMeters(t, r.apneaDynamicMeters) });

  return (
    <View style={styles.section}>
      <AqaSectionHeader title={t("progress.section_records")} />
      {tiles.length === 0 ? (
        <Text style={[styles.muted, styles.spacedTop]}>{t("progress.no_records")}</Text>
      ) : (
        <View style={styles.tileRow}>
          {tiles.map((tile) => (
            <AqaStatTile key={tile.key} label={tile.label} value={tile.value} icon="trophy-outline" accentColor={aqaColors.warning} />
          ))}
        </View>
      )}
    </View>
  );
}

/** Read-only progress of the swimmer chosen in Profile. */
export default function ProgressScreen() {
  const { t, activeSwimmer, progress, isLoadingProgress, progressError, refreshAll } = useMemberStore();

  if (!activeSwimmer) {
    return (
      <AqaAmbientBackground>
        <ScrollView contentContainerStyle={styles.content}>
          <AqaDoubleBezelCard style={styles.card}>
            <AqaEmptyState icon="person-outline" title={t("progress.title")} body={t("progress.no_swimmer")} />
          </AqaDoubleBezelCard>
        </ScrollView>
      </AqaAmbientBackground>
    );
  }

  const refreshControl = (
    <RefreshControl
      refreshing={isLoadingProgress && Boolean(progress)}
      onRefresh={() => void refreshAll()}
      tintColor={aqaColors.accent}
      colors={[aqaColors.primary]}
    />
  );

  return (
    <AqaAmbientBackground>
      <ScrollView contentContainerStyle={styles.content} refreshControl={refreshControl}>
        <AqaSectionHeader title={t("progress.title")} />

        {progress && progressError ? (
          <AqaErrorBanner
            message={progressError === "NETWORK_ERROR" ? t("progress.offline") : t(`errors.${progressError}`)}
          />
        ) : null}

        {!progress ? (
          isLoadingProgress || !progressError ? (
            <View style={styles.loading} accessible accessibilityLabel={t("common.loading")}>
              <ActivityIndicator size="large" color={aqaColors.primary} />
            </View>
          ) : (
            <AqaDoubleBezelCard style={styles.card}>
              <AqaErrorBanner message={t(`errors.${progressError}`)} />
              <AqaIslandButton
                label={t("common.retry")}
                icon="refresh"
                secondary
                onPress={() => void refreshAll()}
                style={styles.spacedTop}
              />
            </AqaDoubleBezelCard>
          )
        ) : (
          <>
            <HeaderCard progress={progress} />
            {progress.reviewCount === 0 ? (
              <AqaDoubleBezelCard style={styles.card}>
                <AqaEmptyState
                  icon="clipboard-outline"
                  title={t("progress.no_review_title")}
                  body={t("progress.no_review_body")}
                />
              </AqaDoubleBezelCard>
            ) : (
              <>
                <BarsSection progress={progress} />
                <BadgesSection progress={progress} />
              </>
            )}
            <AttendanceSection progress={progress} />
            <RecordsSection progress={progress} />
            <Text style={[styles.muted, styles.updated]}>
              {t("progress.updated", {
                date: formatDate(progress.generatedAt),
                time: formatClock(progress.generatedAt),
              })}
            </Text>
          </>
        )}
      </ScrollView>
    </AqaAmbientBackground>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: AqaTokens.spacing.md,
    paddingBottom: AqaTokens.spacing.xl,
  },
  card: {
    marginTop: AqaTokens.spacing.md,
  },
  section: {
    marginTop: AqaTokens.spacing.lg,
  },
  loading: {
    paddingVertical: AqaTokens.spacing.xl,
    alignItems: "center",
  },
  swimmerName: {
    color: aqaColors.textPrimary,
    fontSize: AqaTokens.fontSize.headline,
    fontWeight: "900",
  },
  muted: {
    color: aqaColors.textMuted,
    fontSize: AqaTokens.fontSize.label,
    lineHeight: 19,
  },
  body: {
    color: aqaColors.textPrimary,
    fontSize: AqaTokens.fontSize.body,
    lineHeight: 22,
  },
  spacedTop: {
    marginTop: AqaTokens.spacing.sm,
  },
  groupRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: AqaTokens.spacing.xs,
  },
  groupText: {
    flex: 1,
    color: aqaColors.textPrimary,
    fontSize: AqaTokens.fontSize.label,
    fontWeight: "600",
  },
  groupButton: {
    alignSelf: "flex-start",
    marginTop: AqaTokens.spacing.sm,
  },
  stageRow: {
    flexDirection: "row",
    gap: AqaTokens.spacing.sm,
    alignItems: "center",
    marginTop: AqaTokens.spacing.md,
    paddingTop: AqaTokens.spacing.md,
    borderTopWidth: 1,
    borderTopColor: aqaColors.borderSubtle,
  },
  stageImage: {
    width: 64,
    height: 64,
  },
  eyebrow: {
    color: aqaColors.accent,
    fontSize: AqaTokens.fontSize.caption,
    fontWeight: "800",
    letterSpacing: 0.8,
    textTransform: "uppercase",
  },
  stageName: {
    color: aqaColors.textPrimary,
    fontSize: AqaTokens.fontSize.title,
    fontWeight: "800",
    marginVertical: 2,
  },
  barList: {
    gap: AqaTokens.spacing.sm,
    marginTop: AqaTokens.spacing.sm,
  },
  badgeGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: AqaTokens.spacing.xs,
    marginTop: AqaTokens.spacing.sm,
  },
  badgeCell: {
    width: "31.5%",
    alignItems: "center",
    gap: 4,
    paddingVertical: AqaTokens.spacing.sm,
    paddingHorizontal: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: aqaColors.borderSubtle,
    backgroundColor: aqaColors.surfaceSunken,
  },
  badgeCellCurrent: {
    borderColor: aqaColors.accent,
    backgroundColor: aqaColors.surfaceSelected,
  },
  badgeImage: {
    width: 48,
    height: 48,
  },
  badgeImageLocked: {
    opacity: 0.3,
  },
  badgeName: {
    color: aqaColors.textPrimary,
    fontSize: AqaTokens.fontSize.caption,
    fontWeight: "700",
    textAlign: "center",
  },
  tileRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: AqaTokens.spacing.xs,
    marginTop: AqaTokens.spacing.sm,
  },
  subheading: {
    color: aqaColors.textPrimary,
    fontSize: AqaTokens.fontSize.body,
    fontWeight: "800",
    marginBottom: AqaTokens.spacing.xs,
  },
  sessionRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: AqaTokens.spacing.sm,
    minHeight: AqaTokens.touch.min,
    paddingVertical: AqaTokens.spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: aqaColors.borderSubtle,
  },
  sessionDate: {
    color: aqaColors.textPrimary,
    fontSize: AqaTokens.fontSize.body,
    fontWeight: "700",
    fontVariant: ["tabular-nums"],
  },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: AqaTokens.radii.pill,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  statusPresent: {
    borderColor: aqaColors.success,
    backgroundColor: aqaColors.statusSuccessSoft,
  },
  statusAbsent: {
    borderColor: aqaColors.danger,
    backgroundColor: aqaColors.statusDangerSoft,
  },
  statusText: {
    fontSize: AqaTokens.fontSize.label,
    fontWeight: "800",
  },
  updated: {
    marginTop: AqaTokens.spacing.lg,
    textAlign: "center",
  },
});
