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
  AqaChevronStripe,
  AqaDoubleBezelCard,
  AqaEmptyState,
  AqaErrorBanner,
  AqaIslandButton,
  AqaScreenTitle,
  AqaSectionHeader,
  AqaStatStrip,
  AqaStatTile,
  AqaStrokeBar200,
} from "../../src/components/AqaUi";
import {
  AQA_OFFICIAL_BADGES,
  AQA_PEDAGOGICAL_STAGES,
  getBadgeImageSource,
  getBadgeLabel,
  getBadgeTint,
  getStageDescription,
  getStageLabel,
} from "../../src/assets/badges";
import { MEMBER_STROKE_BAR_KEYS, type MemberProgressResponse } from "../../src/contract";
import { resolveMediaUrl } from "../../src/api/client";
import { formatClock, formatDate, formatGroupSlots } from "../../src/i18n/format";
import { useMemberStore } from "../../src/state/MemberStore";
import { AqaTokens, aqaColors, aqaFonts } from "../../src/theme/tokens";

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

/**
 * Scoreboard header band: full width, black, with the diagonal cyan cut echoing the logo.
 * Swimmer identity and groups on the start side, current pedagogical stage on the end side.
 */
function HeaderBand({ progress }: { progress: MemberProgressResponse }) {
  const { t, locale } = useMemberStore();
  const router = useRouter();
  const stage =
    AQA_PEDAGOGICAL_STAGES.find((s) => s.key === progress.stageKey) ?? AQA_PEDAGOGICAL_STAGES[0];
  const stageLabel = getStageLabel(stage, locale);

  return (
    <View style={styles.band}>
      <AqaChevronStripe width={30} offset={-6} />
      <AqaChevronStripe width={6} offset={34} opacity={0.5} />
      <View style={styles.bandRow}>
        <View style={{ flex: 1 }}>
          {progress.swimmer.photoUrl ? (
            <Image
              source={{ uri: resolveMediaUrl(progress.swimmer.photoUrl) }}
              style={styles.photo}
              accessibilityIgnoresInvertColors
            />
          ) : null}
          <Text style={styles.swimmerName} accessibilityRole="header" numberOfLines={2}>
            {progress.swimmer.fullName}
          </Text>
          <Text style={styles.swimId}>{progress.swimmer.swimId}</Text>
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
        </View>
        <View style={styles.stageBox} accessible accessibilityLabel={`${t("progress.stage")}: ${stageLabel}`}>
          <View style={styles.stageImageFrame}>
            <Image source={getBadgeImageSource(stage.asset)} style={[styles.stageImage, getBadgeTint(stage.asset)]} resizeMode="contain" />
          </View>
          <Text style={styles.eyebrow} numberOfLines={2}>
            {t("progress.stage")}
          </Text>
          <Text style={styles.stageName} numberOfLines={2}>
            {stageLabel}
          </Text>
        </View>
      </View>
      <Text style={[styles.bandBody, styles.spacedTop]}>{getStageDescription(stage, locale)}</Text>
      <AqaIslandButton
        label={t("groups.open_button")}
        icon="swap-horizontal-outline"
        secondary
        compact
        onPress={() => router.push("/groups")}
        style={styles.groupButton}
      />
    </View>
  );
}

/** Three headline numbers under the band: attendance rate, badges unlocked, coach reviews. */
function KeyStats({ progress }: { progress: MemberProgressResponse }) {
  const { t } = useMemberStore();
  const rate = progress.attendance.rate;
  return (
    <AqaStatStrip
      items={[
        {
          key: "rate",
          label: t("progress.stat_attendance"),
          value: rate === null ? "-" : String(rate),
          suffix: rate === null ? undefined : "%",
        },
        {
          key: "badges",
          label: t("progress.stat_badges"),
          value: String(progress.unlockedBadgeKeys.length),
          suffix: `/${AQA_OFFICIAL_BADGES.length}`,
        },
        { key: "reviews", label: t("progress.stat_reviews"), value: String(progress.reviewCount) },
      ]}
    />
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
      <View>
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
                style={[styles.badgeImage, getBadgeTint(badge.asset), !isUnlocked && styles.badgeImageLocked]}
                resizeMode="contain"
              />
              <Text style={[styles.badgeName, !isUnlocked && { color: aqaColors.textLight }]} numberOfLines={2}>
                {name}
              </Text>
              {!isUnlocked ? (
                <View style={styles.badgeLock}>
                  <Ionicons name="lock-closed" size={12} color={aqaColors.textLight} />
                </View>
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

      <Text style={[styles.subheading, styles.spacedTopLarge]}>{t("progress.recent_sessions")}</Text>
      {attendance.recent.length === 0 ? (
        <Text style={styles.muted}>{t("progress.no_sessions")}</Text>
      ) : (
        attendance.recent.map((row, idx) => {
          const present = row.status === "present";
          const statusText = present ? t("progress.present") : t("progress.absent");
          const statusColor = present ? aqaColors.success : aqaColors.dangerText;
          return (
            <View
              key={`${row.date}-${row.time}-${idx}`}
              style={styles.sessionRow}
              accessible
              accessibilityLabel={`${formatDate(row.date)} ${row.time}${row.groupName ? `, ${row.groupName}` : ""}, ${statusText}`}
            >
              <View style={[styles.sessionMarker, { backgroundColor: statusColor }]} />
              <View style={{ flex: 1 }}>
                <Text style={styles.sessionDate}>
                  {formatDate(row.date)} {row.time}
                </Text>
                {row.groupName ? <Text style={styles.muted}>{row.groupName}</Text> : null}
              </View>
              <View style={[styles.statusPill, present ? styles.statusPresent : styles.statusAbsent]}>
                <Ionicons name={present ? "checkmark" : "close"} size={AqaTokens.icon.sm} color={statusColor} />
                <Text style={[styles.statusText, { color: statusColor }]}>{statusText}</Text>
              </View>
            </View>
          );
        })
      )}
    </View>
  );
}

/** Personal bests as a scoreboard table: event on the start side, time or distance on the end side. */
function RecordsSection({ progress }: { progress: MemberProgressResponse }) {
  const { t } = useMemberStore();
  const r = progress.records;
  const rows: Array<{ key: string; label: string; value: string }> = [];
  if (r.chrono25mSec !== null) rows.push({ key: "25", label: t("progress.record_25m"), value: formatSeconds(t, r.chrono25mSec) });
  if (r.chrono50mSec !== null) rows.push({ key: "50", label: t("progress.record_50m"), value: formatSeconds(t, r.chrono50mSec) });
  if (r.maxDistanceMeters !== null) rows.push({ key: "dist", label: t("progress.record_distance"), value: formatMeters(t, r.maxDistanceMeters) });
  if (r.totalDistanceMeters > 0) rows.push({ key: "total", label: t("progress.record_total"), value: formatMeters(t, r.totalDistanceMeters) });
  if (r.apneaStaticSec !== null) rows.push({ key: "static", label: t("progress.record_static"), value: formatSeconds(t, r.apneaStaticSec) });
  if (r.apneaDynamicMeters !== null) rows.push({ key: "dynamic", label: t("progress.record_dynamic"), value: formatMeters(t, r.apneaDynamicMeters) });

  return (
    <View style={styles.section}>
      <AqaSectionHeader title={t("progress.section_records")} />
      {rows.length === 0 ? (
        <Text style={[styles.muted, styles.spacedTop]}>{t("progress.no_records")}</Text>
      ) : (
        rows.map((row) => (
          <View key={row.key} style={styles.recordRow} accessible accessibilityLabel={`${row.label}: ${row.value}`}>
            <Ionicons name="trophy-outline" size={AqaTokens.icon.sm} color={aqaColors.warning} />
            <Text style={styles.recordLabel} numberOfLines={2}>
              {row.label}
            </Text>
            <Text style={styles.recordValue}>{row.value}</Text>
          </View>
        ))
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
        <ScrollView contentContainerStyle={styles.padded}>
          <AqaScreenTitle title={t("progress.title")} />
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
      progressBackgroundColor={aqaColors.surface}
    />
  );

  return (
    <AqaAmbientBackground>
      <ScrollView contentContainerStyle={styles.content} refreshControl={refreshControl}>
        {progress && progressError ? (
          <View style={styles.paddedX}>
            <AqaErrorBanner
              message={progressError === "NETWORK_ERROR" ? t("progress.offline") : t(`errors.${progressError}`)}
            />
          </View>
        ) : null}

        {!progress ? (
          <View style={styles.padded}>
            <AqaScreenTitle title={t("progress.title")} />
            {isLoadingProgress || !progressError ? (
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
            )}
          </View>
        ) : (
          <>
            <HeaderBand progress={progress} />
            <KeyStats progress={progress} />
            <View style={styles.paddedX}>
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
            </View>
          </>
        )}
      </ScrollView>
    </AqaAmbientBackground>
  );
}

const F = aqaFonts;

const styles = StyleSheet.create({
  content: {
    paddingBottom: AqaTokens.spacing.xl,
  },
  padded: {
    padding: AqaTokens.spacing.md,
    paddingBottom: AqaTokens.spacing.xl,
  },
  paddedX: {
    paddingHorizontal: AqaTokens.spacing.md,
  },
  card: {
    marginTop: AqaTokens.spacing.md,
  },
  section: {
    marginTop: AqaTokens.spacing.xl,
  },
  loading: {
    paddingVertical: AqaTokens.spacing.xl,
    alignItems: "center",
  },
  band: {
    backgroundColor: aqaColors.background,
    paddingHorizontal: AqaTokens.spacing.md,
    paddingTop: AqaTokens.spacing.lg,
    paddingBottom: AqaTokens.spacing.md,
    overflow: "hidden",
  },
  bandRow: {
    flexDirection: "row",
    gap: AqaTokens.spacing.sm,
  },
  photo: {
    width: 56,
    height: 56,
    borderRadius: 28,
    marginBottom: 8,
    backgroundColor: aqaColors.surface,
  },
  swimmerName: {
    color: aqaColors.textPrimary,
    fontFamily: F.displayHeavy,
    fontSize: AqaTokens.fontSize.hero,
    lineHeight: AqaTokens.fontSize.hero + 2,
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  swimId: {
    color: aqaColors.textMuted,
    fontFamily: F.displaySemi,
    fontSize: AqaTokens.fontSize.body,
    letterSpacing: AqaTokens.letterSpacing.label,
    marginTop: 4,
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
    fontFamily: F.display,
    fontSize: AqaTokens.fontSize.body,
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
  stageBox: {
    width: 104,
    alignItems: "center",
  },
  stageImageFrame: {
    width: 76,
    height: 76,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: aqaColors.surface,
    borderWidth: 1,
    borderColor: aqaColors.borderAccent,
    borderRadius: AqaTokens.radii.sm,
  },
  stageImage: {
    width: 60,
    height: 60,
  },
  eyebrow: {
    color: aqaColors.accent,
    fontFamily: F.display,
    fontSize: AqaTokens.fontSize.caption,
    letterSpacing: AqaTokens.letterSpacing.label,
    textTransform: "uppercase",
    textAlign: "center",
    marginTop: 8,
  },
  stageName: {
    color: aqaColors.textPrimary,
    fontFamily: F.displayHeavy,
    fontSize: AqaTokens.fontSize.title,
    letterSpacing: AqaTokens.letterSpacing.title,
    textTransform: "uppercase",
    textAlign: "center",
  },
  bandBody: {
    color: aqaColors.textMuted,
    fontFamily: F.body,
    fontSize: AqaTokens.fontSize.label + 1,
    lineHeight: 20,
    maxWidth: "78%",
  },
  groupButton: {
    alignSelf: "flex-start",
    marginTop: AqaTokens.spacing.sm,
  },
  muted: {
    color: aqaColors.textMuted,
    fontFamily: F.body,
    fontSize: AqaTokens.fontSize.label,
    lineHeight: 19,
  },
  body: {
    color: aqaColors.textPrimary,
    fontFamily: F.body,
    fontSize: AqaTokens.fontSize.body,
    lineHeight: 22,
  },
  spacedTop: {
    marginTop: AqaTokens.spacing.xs,
  },
  spacedTopLarge: {
    marginTop: AqaTokens.spacing.lg,
  },
  badgeGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginTop: AqaTokens.spacing.sm,
  },
  badgeCell: {
    width: "23.6%",
    alignItems: "center",
    gap: 4,
    paddingVertical: AqaTokens.spacing.xs,
    paddingHorizontal: 1,
    borderRadius: AqaTokens.radii.sm,
    borderWidth: 1,
    borderColor: aqaColors.borderSubtle,
    backgroundColor: aqaColors.surface,
  },
  badgeCellCurrent: {
    borderColor: aqaColors.accent,
    backgroundColor: aqaColors.surfaceSelected,
  },
  badgeImage: {
    width: 44,
    height: 44,
  },
  badgeImageLocked: {
    opacity: 0.28,
  },
  badgeName: {
    color: aqaColors.textPrimary,
    fontFamily: F.display,
    fontSize: AqaTokens.fontSize.caption,
    // No tracking: "BREASTSTROKER" must fit a quarter-width cell on one line.
    letterSpacing: 0,
    textTransform: "uppercase",
    textAlign: "center",
  },
  badgeLock: {
    position: "absolute",
    top: 4,
    end: 4,
  },
  tileRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: AqaTokens.spacing.xs,
    marginTop: AqaTokens.spacing.sm,
  },
  subheading: {
    color: aqaColors.textPrimary,
    fontFamily: F.display,
    fontSize: AqaTokens.fontSize.bodyLarge,
    letterSpacing: AqaTokens.letterSpacing.title,
    textTransform: "uppercase",
    marginBottom: AqaTokens.spacing.xxs,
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
  sessionMarker: {
    width: 3,
    alignSelf: "stretch",
  },
  sessionDate: {
    color: aqaColors.textPrimary,
    fontFamily: F.display,
    fontSize: AqaTokens.fontSize.bodyLarge,
    letterSpacing: 0.4,
    fontVariant: ["tabular-nums"],
  },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    borderRadius: AqaTokens.radii.sm,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3,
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
    fontFamily: F.display,
    fontSize: AqaTokens.fontSize.label,
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
  recordRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: AqaTokens.spacing.sm,
    minHeight: 56,
    borderBottomWidth: 1,
    borderBottomColor: aqaColors.borderSubtle,
  },
  recordLabel: {
    flex: 1,
    color: aqaColors.textPrimary,
    fontFamily: F.display,
    fontSize: AqaTokens.fontSize.bodyLarge,
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
  recordValue: {
    color: aqaColors.warning,
    fontFamily: F.displayHeavy,
    fontSize: AqaTokens.fontSize.display,
    fontVariant: ["tabular-nums"],
  },
  updated: {
    marginTop: AqaTokens.spacing.lg,
    textAlign: "center",
  },
});
