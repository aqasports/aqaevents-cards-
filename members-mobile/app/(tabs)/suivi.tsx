import React, { useState } from "react";
import { Image, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { AqaIslandButton, AqaSegmentedControl, Txt } from "../../src/components/AqaUi";
import { ClientDetails } from "../../src/components/ClientDetails";
import { SwimmerScreen } from "../../src/components/SwimmerScreen";
import {
  AQA_OFFICIAL_BADGES,
  AQA_STROKE_BARS,
  getBadgeImageSource,
  getBadgeLabel,
  getBadgeTint,
  getStrokeBarLabel,
  getStrokeBarShortLabel,
} from "../../src/assets/badges";
import type { MemberProgressResponse } from "../../src/contract";
import { formatClock, formatDate, formatGroupSlots, formatLongDate } from "../../src/i18n/format";
import { useDetails } from "../../src/state/details";
import { useMemberStore } from "../../src/state/MemberStore";
import { aqaColors } from "../../src/theme/tokens";

type Translate = (key: string, params?: Record<string, string | number>) => string;
type Session = MemberProgressResponse["attendance"]["recent"][number];

const TABS = ["progress", "attendance"] as const;
const BADGES = [...AQA_OFFICIAL_BADGES].sort((a, b) => a.order - b.order);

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

/** Nothing recorded yet. Offers a group only to a swimmer who has none. */
function NotStarted({ progress }: { progress: MemberProgressResponse }) {
  const { t } = useMemberStore();
  const router = useRouter();
  const { attendance, groups, groupStatus } = progress;
  const swam = attendance.total > 0 || Boolean(attendance.excused);
  const noGroup = groupStatus ? groupStatus === "none" || groupStatus === "rejected" : groups.length === 0;
  return (
    <View style={styles.empty}>
      <Image source={getBadgeImageSource("starter.png")} style={styles.emptyBadge} resizeMode="contain" accessible={false} />
      <Txt v="heading" accessibilityRole="header" style={styles.center}>
        {t(swam ? "progress.no_review_title" : "progress.start_title")}
      </Txt>
      <Txt color={aqaColors.textMuted} style={[styles.center, { maxWidth: 300 }]}>
        {t(swam ? "progress.no_review_body" : "progress.start_body")}
      </Txt>
      {noGroup ? <AqaIslandButton label={t("groups.find_button")} onPress={() => router.navigate("/")} /> : null}
    </View>
  );
}

function Badges({ progress }: { progress: MemberProgressResponse }) {
  const { t, locale } = useMemberStore();
  const unlocked = new Set(progress.unlockedBadgeKeys);
  const current = BADGES.find((b) => b.key === progress.badgeKey) ?? BADGES[0];
  const next = BADGES.find((b) => !unlocked.has(b.key));
  return (
    <>
      <View style={styles.currentBadge}>
        <Image
          source={getBadgeImageSource(current.asset)}
          style={[styles.bigBadge, getBadgeTint(current.asset)]}
          resizeMode="contain"
          accessible={false}
        />
        <View style={{ flex: 1, gap: 4 }}>
          <Txt v="meta" color={aqaColors.textMuted}>
            {t("progress.current_badge")}
          </Txt>
          <Txt v="screen" accessibilityRole="header">
            {getBadgeLabel(current, locale)}
          </Txt>
          <Txt>{next ? t("progress.next_badge", { name: getBadgeLabel(next, locale) }) : t("progress.all_badges")}</Txt>
        </View>
      </View>
      <View style={styles.badgeGrid}>
        {BADGES.map((badge) => {
          const on = unlocked.has(badge.key);
          return (
            <View
              key={badge.key}
              style={styles.badgeCell}
              accessible
              accessibilityRole="image"
              accessibilityLabel={t(on ? "progress.badge_unlocked" : "progress.badge_locked", {
                name: getBadgeLabel(badge, locale),
              })}
            >
              <Image
                source={getBadgeImageSource(badge.asset)}
                style={[styles.badge, getBadgeTint(badge.asset), !on && styles.badgeLocked]}
                resizeMode="contain"
              />
            </View>
          );
        })}
      </View>
    </>
  );
}

/** Each bar runs from 0 to 200%: cyan up to 100% (technique), amber above it (elite). */
function Strokes({ progress }: { progress: MemberProgressResponse }) {
  const { t, locale } = useMemberStore();
  return (
    <View style={[styles.card, { gap: 14 }]}>
      <View>
        <Txt v="heading" accessibilityRole="header">
          {t("progress.section_bars")}
        </Txt>
        {progress.lastReviewAt ? (
          <Txt v="meta" color={aqaColors.textMuted}>
            {t("progress.reviews_count", {
              count: progress.reviewCount,
              date: formatLongDate(t, progress.lastReviewAt, "year"),
            })}
          </Txt>
        ) : null}
      </View>
      {AQA_STROKE_BARS.map((bar) => {
        const value = Math.max(0, Math.min(200, Math.round(progress.bars[bar.key])));
        const elite = value > 100;
        return (
          <View
            key={bar.key}
            style={styles.strokeRow}
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel={`${getStrokeBarLabel(bar, locale)}, ${t(elite ? "progress.zone_elite" : "progress.zone_tech")}`}
            accessibilityValue={{ min: 0, max: 200, now: value, text: `${value}%` }}
          >
            <Txt v="label" numberOfLines={1} adjustsFontSizeToFit style={styles.strokeName}>
              {getStrokeBarShortLabel(bar, locale)}
            </Txt>
            <View style={styles.track}>
              <View style={{ width: `${Math.min(value, 100) / 2}%`, backgroundColor: aqaColors.primary }} />
              {elite ? <View style={{ width: `${(value - 100) / 2}%`, backgroundColor: aqaColors.warning }} /> : null}
              <View style={styles.halfMark} />
            </View>
            <View style={styles.strokeValue}>
              <Txt v="button" color={elite ? aqaColors.warning : aqaColors.text}>
                {value}%
              </Txt>
            </View>
          </View>
        );
      })}
      <View style={styles.legend} importantForAccessibility="no-hide-descendants">
        <Txt v="tiny" color={aqaColors.primary}>
          {t("progress.legend_tech_done")}
        </Txt>
        <Txt v="tiny" color={aqaColors.warning}>
          {t("progress.legend_elite")}
        </Txt>
      </View>
    </View>
  );
}

function Records({ progress }: { progress: MemberProgressResponse }) {
  const { t } = useMemberStore();
  const r = progress.records;
  const tiles: Array<[label: string, value: string]> = [];
  if (r.chrono25mSec !== null) tiles.push([t("progress.record_25m"), formatSeconds(t, r.chrono25mSec)]);
  if (r.chrono50mSec !== null) tiles.push([t("progress.record_50m"), formatSeconds(t, r.chrono50mSec)]);
  if (r.maxDistanceMeters !== null) tiles.push([t("progress.record_distance"), formatMeters(t, r.maxDistanceMeters)]);
  if (r.totalDistanceMeters > 0) tiles.push([t("progress.record_total"), formatMeters(t, r.totalDistanceMeters)]);
  if (r.apneaStaticSec !== null) tiles.push([t("progress.record_static"), formatSeconds(t, r.apneaStaticSec)]);
  if (r.apneaDynamicMeters !== null) tiles.push([t("progress.record_dynamic"), formatMeters(t, r.apneaDynamicMeters)]);
  if (tiles.length === 0) return null;
  return (
    <View style={{ gap: 12 }}>
      <Txt v="heading" accessibilityRole="header">
        {t("progress.section_records")}
      </Txt>
      <View style={styles.tiles}>
        {tiles.map(([label, value]) => (
          <View key={label} style={styles.tile} accessible accessibilityLabel={`${label}: ${value}`}>
            <Txt v="stat" numberOfLines={1} adjustsFontSizeToFit>
              {value}
            </Txt>
            <Txt v="meta" color={aqaColors.textMuted}>
              {label}
            </Txt>
          </View>
        ))}
      </View>
    </View>
  );
}

function CoachWord({ word }: { word: NonNullable<MemberProgressResponse["coachWord"]> }) {
  const { t, isRtl } = useMemberStore();
  return (
    <View style={[styles.card, { gap: 6 }]}>
      <Txt v="heading" accessibilityRole="header">
        {t("progress.coach_word")}
      </Txt>
      <Txt selectable>{word.text}</Txt>
      <Txt v="meta" color={aqaColors.textMuted}>
        {[word.coachName ? t("chat.coach_name", { name: word.coachName }) : "", formatLongDate(t, word.date, "year")]
          .filter(Boolean)
          .join(isRtl ? "، " : ", ")}
      </Txt>
    </View>
  );
}

const STATUS = {
  present: { label: "progress.present", color: aqaColors.success, fill: aqaColors.success },
  absent: { label: "progress.absent", color: aqaColors.dangerText, fill: "transparent" },
  excused: { label: "progress.excused", color: aqaColors.warning, fill: aqaColors.statusWarningSoft },
} as const;

const statusOf = (s: Session) => STATUS[s.excused ? "excused" : s.status];

function Attendance({ progress }: { progress: MemberProgressResponse }) {
  const { t } = useMemberStore();
  const { rate, present, total, recent } = progress.attendance;
  return (
    <>
      {rate === null ? null : (
        <View style={styles.rate} accessible accessibilityLabel={`${rate}% ${t("progress.rate_text")}. ${t("progress.attended", { present, total })}`}>
          <Txt v="hero">{rate}%</Txt>
          <View style={{ flex: 1, paddingBottom: 4 }}>
            <Txt>{t("progress.rate_text")}</Txt>
            <Txt v="meta" color={aqaColors.textMuted}>
              {t("progress.attended", { present, total })}
            </Txt>
          </View>
        </View>
      )}
      {recent.length > 0 ? (
        <>
          <Txt v="heading" accessibilityRole="header">
            {t("progress.recent_sessions")}
          </Txt>
          {/* Oldest first, so the newest mark is where the eye ends. The list below says the same in words. */}
          <View style={styles.marks} importantForAccessibility="no-hide-descendants">
            {[...recent].reverse().map((s, i) => (
              <View key={i} style={[styles.mark, { backgroundColor: statusOf(s).fill, borderColor: statusOf(s).color }]} />
            ))}
          </View>
          <View style={styles.legend} importantForAccessibility="no-hide-descendants">
            {Object.values(STATUS).map((s) => (
              <View key={s.label} style={styles.legendItem}>
                <View style={[styles.legendMark, { backgroundColor: s.fill, borderColor: s.color }]} />
                <Txt v="meta">{t(s.label)}</Txt>
              </View>
            ))}
          </View>
        </>
      ) : null}
      <Txt v="meta" color={aqaColors.textMuted}>
        {t("progress.excused_note")}
      </Txt>
      <View>
        {recent.map((s, i) => (
          <View key={i} style={styles.session} accessible>
            <View style={{ flex: 1 }}>
              <Txt v="name">{formatLongDate(t, s.date, "weekday")}</Txt>
              {s.groupName ? (
                <Txt v="meta" color={aqaColors.textMuted} numberOfLines={1}>
                  {s.groupName}
                </Txt>
              ) : null}
            </View>
            <Txt v="meta" color={aqaColors.textMuted}>
              {s.time}
            </Txt>
            <Txt v="label" color={statusOf(s).color} style={{ minWidth: 62 }}>
              {t(statusOf(s).label)}
            </Txt>
          </View>
        ))}
      </View>
    </>
  );
}

/** The swimmer's groups and times; opens the group requests. */
function GroupRow({ progress }: { progress: MemberProgressResponse }) {
  const { t, isRtl } = useMemberStore();
  const router = useRouter();
  return (
    <Pressable
      onPress={() => router.push("/groups")}
      accessibilityRole="button"
      android_ripple={{ color: aqaColors.rippleLight }}
      style={styles.groupRow}
    >
      <Ionicons name="people-outline" size={24} color={aqaColors.textMuted} accessible={false} />
      <View style={{ flex: 1, gap: 2 }}>
        <Txt v="name">{t("groups.open_button")}</Txt>
        {progress.groups.length === 0 ? (
          <Txt v="meta" color={aqaColors.textMuted}>
            {t("progress.no_group")}
          </Txt>
        ) : (
          progress.groups.map((g) => (
            <Txt key={g.id} v="meta" color={aqaColors.textMuted}>
              {g.slots.length > 0 ? `${g.name} - ${formatGroupSlots(t, g.slots)}` : g.name}
            </Txt>
          ))
        )}
      </View>
      <Ionicons name={isRtl ? "chevron-back" : "chevron-forward"} size={20} color={aqaColors.textMuted} accessible={false} />
    </Pressable>
  );
}

/** Progress and attendance of the swimmer chosen at the top. Read-only. */
export default function SuiviScreen() {
  const { t } = useMemberStore();
  const [tab, setTab] = useState<(typeof TABS)[number]>("progress");
  const { details, reload } = useDetails();
  return (
    <SwimmerScreen onRefresh={() => void reload()}>
      {(p) => (
        <>
          <AqaSegmentedControl
            values={TABS}
            labels={[t("progress.tab_progress"), t("progress.tab_attendance")]}
            selectedValue={tab}
            onValueChanged={setTab}
          />
          {tab === "progress" ? (
            <>
              {p.reviewCount === 0 ? (
                <NotStarted progress={p} />
              ) : (
                <>
                  <Badges progress={p} />
                  <Strokes progress={p} />
                </>
              )}
              <Records progress={p} />
              {p.coachWord ? <CoachWord word={p.coachWord} /> : null}
              {details ? <ClientDetails details={details} records={p.records} /> : null}
            </>
          ) : p.attendance.total === 0 && !p.attendance.excused ? (
            p.reviewCount > 0 ? <Txt style={styles.center}>{t("home.no_rate")}</Txt> : <NotStarted progress={p} />
          ) : (
            <Attendance progress={p} />
          )}
          <GroupRow progress={p} />
          <Txt v="meta" color={aqaColors.textMuted} style={styles.center}>
            {t("progress.updated", { date: formatDate(p.generatedAt), time: formatClock(p.generatedAt) })}
          </Txt>
        </>
      )}
    </SwimmerScreen>
  );
}

const styles = StyleSheet.create({
  center: { textAlign: "center" },
  card: { padding: 16, borderRadius: 8, backgroundColor: aqaColors.surface },
  empty: { alignItems: "center", gap: 12, paddingVertical: 32, paddingHorizontal: 16 },
  emptyBadge: { width: 128, height: 128 },
  currentBadge: { flexDirection: "row", alignItems: "center", gap: 16 },
  bigBadge: { width: 136, height: 136 },
  badgeGrid: { flexDirection: "row", flexWrap: "wrap", rowGap: 10 },
  badgeCell: { width: "25%", aspectRatio: 1, padding: 5 },
  badge: { width: "100%", height: "100%" },
  badgeLocked: { opacity: 0.22 },
  strokeRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  strokeName: { width: 84 },
  strokeValue: { minWidth: 46, alignItems: "flex-end" },
  track: {
    flex: 1,
    height: 10,
    flexDirection: "row",
    borderRadius: 2,
    overflow: "hidden",
    backgroundColor: aqaColors.border,
  },
  halfMark: { position: "absolute", start: "50%", top: 0, bottom: 0, width: 2, backgroundColor: aqaColors.surface },
  legend: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 8 },
  tiles: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  tile: { flexGrow: 1, flexBasis: "30%", gap: 2, padding: 12, borderRadius: 8, backgroundColor: aqaColors.surface },
  rate: { flexDirection: "row", alignItems: "flex-end", gap: 14 },
  marks: { flexDirection: "row", gap: 5 },
  mark: { flex: 1, maxWidth: 40, height: 34, borderRadius: 3, borderWidth: 2 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 7 },
  legendMark: { width: 12, height: 12, borderRadius: 3, borderWidth: 2 },
  session: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    minHeight: 52,
    paddingVertical: 6,
    borderTopWidth: 1,
    borderTopColor: aqaColors.border,
  },
  groupRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 12,
    paddingVertical: 14,
    borderTopWidth: 1,
    borderTopColor: aqaColors.border,
  },
});
