import React, { useCallback, useEffect, useMemo, useReducer, useState } from "react";
import { AppState, Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { coachApiClient, errorText } from "../../src/api/client";
import {
  AqaButton,
  AqaChips,
  AqaEmpty,
  AqaIconButton,
  AqaRow,
  AqaScreen,
  AqaSection,
  AqaTag,
  Icon,
  Txt,
} from "../../src/components/AqaUi";
import { AqaScopeLine, AqaTabHeader } from "../../src/components/TabHeader";
import type { SwimSessionSummary } from "../../src/contract";
import { findCurrentSession } from "../../src/contract/rules";
import { formatDay, formatTimeRange, localToday } from "../../src/i18n/format";
import { tell } from "../../src/social";
import { useCoachStore } from "../../src/state/CoachStore";
import { AqaTokens, aqaColors as C } from "../../src/theme/tokens";

const T = AqaTokens;

export default function TodaySessionsScreen() {
  const router = useRouter();
  const { bootstrap, shown, user, isRefreshing, refreshWorkspace, t, locale } = useCoachStore();

  const [selectedDateFilter, setSelectedDateFilter] = useState<string>("TODAY");
  const [respondingId, setRespondingId] = useState<string | null>(null);

  // The current session follows the phone's clock: read it again each time the coach looks (no timer).
  const [, readClock] = useReducer((n: number) => n + 1, 0);
  useFocusEffect(useCallback(() => readClock(), []));
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") readClock();
    });
    return () => sub.remove();
  }, []);

  const now = new Date();
  const todayIso = localToday(now);

  const allSessions = useMemo(
    () =>
      [...shown.sessions].sort((a, b) => {
        const cmpDate = a.sessionDate.localeCompare(b.sessionDate);
        if (cmpDate !== 0) return cmpDate;
        return a.startTime.localeCompare(b.startTime);
      }),
    [shown.sessions]
  );

  const dateFilterOptions = useMemo(() => {
    const uniqueDates = Array.from(
      new Set(allSessions.map((s) => s.sessionDate).filter(Boolean))
    ).sort();
    return ["TODAY", "ALL_WEEK", ...uniqueDates];
  }, [allSessions]);

  const filteredSessions = useMemo(() => {
    if (selectedDateFilter === "ALL_WEEK") return allSessions;
    const targetDate =
      selectedDateFilter === "TODAY" ? todayIso : selectedDateFilter;
    // Not bootstrap.todaySessions: on a day off the server fills it with other days' sessions.
    return allSessions.filter((s) => s.sessionDate === targetDate);
  }, [allSessions, selectedDateFilter, todayIso]);

  const incomingReplacements = useMemo(
    () =>
      (bootstrap?.pendingRequests ?? []).filter((r) => r.isIncomingRequest),
    [bootstrap?.pendingRequests]
  );

  const handleRespondReplacement = async (id: string, accept: boolean) => {
    setRespondingId(id);
    try {
      await coachApiClient.respondReplacement(id, accept);
      await refreshWorkspace();
    } catch (err) {
      void tell(t("common.error"), errorText(err, t));
    } finally {
      setRespondingId(null);
    }
  };

  const chipLabel = (opt: string) => {
    if (opt === "TODAY") return t("today.filter_today");
    if (opt === "ALL_WEEK") return t("today.filter_week");
    return formatDay(opt, locale);
  };

  const open = (session: SwimSessionSummary) => router.push(`/sessions/${session.id}`);
  const scan = (session: SwimSessionSummary) => router.push(`/sessions/${session.id}?qr=1`);

  const isMine = (s: SwimSessionSummary) =>
    s.actualCoachId
      ? s.actualCoachId === user?.coachId
      : Boolean(user && shown.groups.find((g) => g.id === s.groupId)?.coachIds?.includes(user.coachId));
  const current = findCurrentSession(allSessions, now, isMine);
  // On another day's list, only a session of that day is put forward.
  const next =
    current && (selectedDateFilter === "TODAY" || filteredSessions.includes(current.session)) ? current.session : null;
  const nextIsToday = next?.sessionDate === todayIso;
  const nextLabel = current?.live
    ? t("today.now")
    : `${t("today.next")}${next && !nextIsToday ? ` · ${formatDay(next.sessionDate, locale, "long")}` : ""}`;
  const others = filteredSessions.filter((s) => s !== next);

  return (
    <AqaScreen>
      <AqaTabHeader title={t("nav.today")} subtitle={formatDay(todayIso, locale, "long")} />
      <AqaScopeLine />
      <ScrollView
        contentContainerStyle={{ paddingBottom: T.spacing.xl }}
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
        {/* Requests come first: they need an answer. */}
        {incomingReplacements.map((rep) => (
          <View key={rep.id} style={styles.request}>
            <View style={styles.line}>
              <Icon name="swap-horizontal" color={C.warning} />
              <Txt v="name" style={styles.flex}>
                {t("today.coverage_for", { name: rep.originalCoachName })}
              </Txt>
            </View>
            <Txt>
              {rep.groupName}
            </Txt>
            <Txt>
              {formatDay(rep.sessionDate, locale)} · {formatTimeRange(rep.startTime, rep.endTime)}
            </Txt>
            <Txt v="meta" color={C.textMuted}>
              {rep.pool}
              {rep.reason ? ` · ${rep.reason}` : ""}
            </Txt>
            <View style={styles.actions}>
              <AqaButton
                label={t("replacements.decline")}
                kind="secondary"
                loading={respondingId === rep.id}
                disabled={respondingId !== null && respondingId !== rep.id}
                onPress={() => void handleRespondReplacement(rep.id, false)}
                style={styles.flex}
              />
              <AqaButton
                label={t("replacements.accept")}
                loading={respondingId === rep.id}
                disabled={respondingId !== null && respondingId !== rep.id}
                onPress={() => void handleRespondReplacement(rep.id, true)}
                style={styles.flex}
              />
            </View>
          </View>
        ))}

        <AqaChips
          label={t("today.date_filters")}
          options={dateFilterOptions.map((key) => ({ key, label: chipLabel(key) }))}
          value={selectedDateFilter}
          onChange={setSelectedDateFilter}
        />

        {next ? (
          <View style={styles.next}>
            <Pressable
              onPress={() => open(next)}
              accessibilityRole="button"
              accessibilityLabel={`${nextLabel}, ${next.groupName}, ${next.startTime} - ${next.endTime}, ${next.pool}`}
              style={({ pressed }) => pressed && { opacity: 0.8 }}
            >
              <Txt v="label" color={C.onPrimary}>
                {nextLabel}
              </Txt>
              <View style={styles.nextTime}>
                <Txt v="hero" color={C.onPrimary} style={styles.numbers}>
                  {next.startTime}
                </Txt>
                <Txt v="stat" color={C.onPrimary} style={styles.numbers}>
                  {next.endTime}
                </Txt>
              </View>
              <Txt v="heading" color={C.onPrimary}>
                {next.groupName}
              </Txt>
              <Txt v="strong" color={C.onPrimary}>
                {[next.pool, next.isReplacement ? t("today.replacement") : null, t(next.totalMembers === 1 ? "groups.members_one" : "groups.members_count", { count: next.totalMembers })]
                  .filter(Boolean)
                  .join(" · ")}
              </Txt>
            </Pressable>
            <View style={styles.actions}>
              <Pressable
                onPress={() => open(next)}
                accessibilityRole="button"
                android_ripple={{ color: C.rippleLight }}
                style={({ pressed }) => [styles.nextButton, styles.flex, pressed && { opacity: 0.8 }]}
              >
                <Txt v="button">{t(nextIsToday ? "today.open_attendance" : "today.open_session")}</Txt>
              </Pressable>
              {nextIsToday && !next.isViewOnly ? (
                <Pressable
                  onPress={() => scan(next)}
                  accessibilityRole="button"
                  accessibilityLabel={t("today.scan_qr")}
                  android_ripple={{ color: C.rippleLight }}
                  style={({ pressed }) => [styles.nextButton, styles.nextScan, pressed && { opacity: 0.8 }]}
                >
                  <Icon name="qr-code-outline" size={T.icon.lg} color={C.text} />
                </Pressable>
              ) : null}
            </View>
          </View>
        ) : null}

        {others.map((session, index) => (
          <React.Fragment key={session.id}>
            {/* Several days in one list: each day gets its heading. */}
            {selectedDateFilter === "ALL_WEEK" && session.sessionDate !== others[index - 1]?.sessionDate ? (
              <AqaSection title={formatDay(session.sessionDate, locale, "long")} />
            ) : null}
            <SessionRow session={session} onOpen={() => open(session)} onScan={() => scan(session)} />
          </React.Fragment>
        ))}

        {filteredSessions.length === 0 ? (
          <AqaEmpty icon="calendar-clear-outline" text={t("today.empty")}>
            {selectedDateFilter !== "ALL_WEEK" ? (
              <AqaButton kind="secondary" label={t("today.filter_week")} onPress={() => setSelectedDateFilter("ALL_WEEK")} />
            ) : null}
          </AqaEmpty>
        ) : null}
      </ScrollView>
    </AqaScreen>
  );
}

function SessionRow({ session, onOpen, onScan }: { session: SwimSessionSummary; onOpen: () => void; onScan: () => void }) {
  const { t } = useCoachStore();
  const done = session.isCompleted || session.isCancelled;
  // Present counts only mean something once attendance has started.
  const count = t("today.attendance_progress", { present: session.presentCount, total: session.totalMembers || "--" });
  const status = session.isCancelled
    ? t("session.status_cancelled")
    : session.isCompleted
      ? `${t("session.status_completed")} · ${count}`
      : t(session.totalMembers === 1 ? "groups.members_one" : "groups.members_count", { count: session.totalMembers });
  return (
    // Two separate buttons side by side: one inside the other is unreachable with a screen reader.
    <AqaRow>
      <Pressable
        onPress={onOpen}
        android_ripple={{ color: C.rippleLight }}
        accessibilityRole="button"
        accessibilityLabel={`${session.groupName}, ${session.startTime} - ${session.endTime}, ${session.pool}, ${status}`}
        style={({ pressed }) => [styles.session, pressed && { opacity: 0.7 }]}
      >
      <View style={styles.time}>
        <Txt v="stat" color={done ? C.textMuted : C.text} style={styles.numbers}>
          {session.startTime}
        </Txt>
        <Txt v="label" color={C.textMuted} style={styles.numbers}>
          {session.endTime}
        </Txt>
      </View>
      <View style={styles.flex}>
        <Txt v="name" color={done ? C.textMuted : C.text} style={session.isCancelled && { textDecorationLine: "line-through" }}>
          {session.groupName}
        </Txt>
        <Txt v="meta" color={C.textMuted} numberOfLines={1}>
          {session.pool}
        </Txt>
        <View style={styles.line}>
          {done ? (
            <Icon
              name={session.isCancelled ? "close-circle" : "checkmark-circle"}
              size={T.icon.sm}
              color={session.isCancelled ? C.danger : C.success}
            />
          ) : null}
          <Txt v="meta" color={session.isCancelled ? C.danger : done ? C.success : C.textMuted} style={{ flexShrink: 1 }}>
            {status}
          </Txt>
        </View>
        {session.isReplacement ? <AqaTag label={t("today.replacement")} tone="warning" /> : null}
      </View>
      </Pressable>
      {!done && !session.isViewOnly ? (
        <AqaIconButton icon="qr-code-outline" label={`${t("today.scan_qr")}: ${session.groupName}`} onPress={onScan} />
      ) : null}
    </AqaRow>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  numbers: { fontVariant: ["tabular-nums"] },
  line: { flexDirection: "row", alignItems: "center", gap: 6 },
  actions: { flexDirection: "row", gap: T.spacing.xs, marginTop: T.spacing.sm },
  request: { backgroundColor: C.warningSoft, padding: T.spacing.md, gap: 2, marginBottom: 1 },
  next: { backgroundColor: C.primary, padding: T.spacing.md, marginTop: 4 },
  nextTime: { flexDirection: "row", alignItems: "baseline", gap: T.spacing.sm },
  nextButton: {
    minHeight: T.touch.button,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: T.radii.sm,
    backgroundColor: C.background,
    overflow: "hidden",
  },
  nextScan: { width: 60 },
  session: { flex: 1, flexDirection: "row", alignItems: "center", gap: T.spacing.sm, minHeight: T.touch.min },
  time: { minWidth: 62 },
});
