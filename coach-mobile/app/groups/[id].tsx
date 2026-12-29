import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { coachApiClient } from "../../src/api/client";
import {
  AqaBadgeImage,
  AqaEmpty,
  AqaLoadError,
  AqaLoading,
  AqaNotice,
  AqaRow,
  AqaScreen,
  AqaScreenHeader,
  AqaSegmented,
  AqaTag,
  ForwardIcon,
  Txt,
} from "../../src/components/AqaUi";
import {
  normalizeMember,
  normalizeSession,
  type SwimMemberSummary,
  type SwimSessionSummary,
} from "../../src/contract";
import { formatCategory, formatDay, formatRate, formatTimeRange } from "../../src/i18n/format";
import { useCoachStore } from "../../src/state/CoachStore";
import { AqaTokens, aqaColors as C } from "../../src/theme/tokens";

export default function GroupDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { t, locale, bootstrap } = useCoachStore();
  const hasDataRef = useRef(false);
  // The server takes seconds to answer: show what the phone already knows about this group meanwhile.
  const known = bootstrap?.groups.find((g) => g.id === id);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [activeTab, setActiveTab] = useState<number>(0);
  const [isViewOnly, setIsViewOnly] = useState(false);
  const [groupInfo, setGroupInfo] = useState<{
    name: string;
    category: string;
    pool: string;
    startTime: string;
    endTime: string;
  }>({
    name: known?.name ?? "Groupe AQA",
    category: known?.category ?? "",
    pool: known?.pool ?? "Piscine AQA",
    startTime: known?.startTime ?? "18:00",
    endTime: known?.endTime ?? "19:00",
  });
  const [staffList, setStaffList] = useState<
    Array<{ coachName: string; role: string }>
  >([]);
  const [members, setMembers] = useState<SwimMemberSummary[]>(() => (bootstrap?.members ?? []).filter((m) => m.groupId === id));
  const [sessions, setSessions] = useState<SwimSessionSummary[]>(() => (bootstrap?.sessions ?? []).filter((s) => s.groupId === id));

  useEffect(() => {
    if (!id) return;
    (async () => {
      try {
        if (!hasDataRef.current) setLoading(true);
        setLoadError(false);
        const res = await coachApiClient.getGroupDetail(id);
        const gObj =
          res.group && typeof res.group === "object"
            ? (res.group as Record<string, unknown>)
            : {};
        setGroupInfo({
          name: String(gObj.name || "Groupe AQA"),
          category: String(gObj.category || ""),
          pool: String(gObj.pool || "Bassin Principal"),
          startTime: String(gObj.startTime || "18:00"),
          endTime: String(gObj.endTime || "19:00"),
        });
        setIsViewOnly(Boolean(res.isViewOnly));

        const rawStaff = Array.isArray(res.staff)
          ? (res.staff as Array<Record<string, unknown>>)
          : [];
        setStaffList(
          rawStaff.map((st) => {
            const coachObj =
              st.coach && typeof st.coach === "object"
                ? (st.coach as Record<string, unknown>)
                : null;
            return {
              coachName: String(
                st.coachName || coachObj?.name || "Coach AQA"
              ),
              role: String(st.role || "coach"),
            };
          })
        );

        const rawMembers = Array.isArray(res.members)
          ? (res.members as Array<Record<string, unknown>>)
          : [];
        setMembers(rawMembers.map(normalizeMember));

        const rawSessions = Array.isArray(res.upcomingSessions)
          ? (res.upcomingSessions as Array<Record<string, unknown>>)
          : Array.isArray(res.sessions)
          ? (res.sessions as Array<Record<string, unknown>>)
          : [];
        setSessions(rawSessions.map(normalizeSession));
        hasDataRef.current = true;
      } catch {
        // Without this the screen showed default hours as if they were the group's.
        if (!hasDataRef.current) setLoadError(true);
      } finally {
        setLoading(false);
      }
    })();
    // This screen stays open under a session: closing the session refreshes the workspace, and the
    // counts here follow.
  }, [bootstrap?.swimmers, id, reloadKey]);

  if (loadError) {
    return (
      <AqaScreen>
        <AqaScreenHeader title={t("common.error")} />
        <AqaLoadError text={t("groups.load_failed")} onRetry={() => setReloadKey((k) => k + 1)} />
      </AqaScreen>
    );
  }

  if (loading && !known) {
    return (
      <AqaScreen>
        <AqaScreenHeader title={t("common.loading")} />
        <AqaLoading />
      </AqaScreen>
    );
  }

  return (
    <AqaScreen>
      <AqaScreenHeader
        title={groupInfo.name}
        subtitle={[formatTimeRange(groupInfo.startTime, groupInfo.endTime), groupInfo.pool, formatCategory(groupInfo.category, locale)]
          .filter(Boolean)
          .join(" · ")}
        rightSlot={loading ? <ActivityIndicator color={C.primary} accessibilityLabel={t("common.loading")} /> : null}
      />
      {isViewOnly ? <AqaNotice icon="eye-outline" tone="warning" text={t("common.view_only")} /> : null}
      {staffList.length > 0 ? (
        <Txt v="meta" color={C.textMuted} style={styles.staff}>
          {staffList.map((st) => `${st.coachName} (${t(`role.${st.role}`)})`).join(", ")}
        </Txt>
      ) : null}
      <AqaSegmented
        // The phone's own copy can miss swimmers and sessions: no totals until the server has answered.
        labels={
          loading
            ? [t("groups.roster"), t("groups.recent_sessions")]
            : [`${t("groups.roster")} (${members.length})`, `${t("groups.recent_sessions")} (${sessions.length})`]
        }
        value={activeTab}
        onChange={setActiveTab}
      />

      <ScrollView key={activeTab} style={styles.flex} contentContainerStyle={{ paddingBottom: AqaTokens.spacing.xl }}>
        {activeTab === 0
          ? members.map((m) => (
              <AqaRow
                key={m.id}
                onPress={() => router.push(`/members/${m.id}`)}
                accessibilityLabel={`${m.fullName}, ${t("groups.attendance_rate", { rate: formatRate(m) })}, ${t(
                  "groups.pres_abs_spoken",
                  { present: m.totalPresences, absent: m.totalAbsences }
                )}`}
                accessibilityHint={t("suivi.open_file")}
              >
                <AqaBadgeImage asset={m.badgeAsset || m.stageAsset} size={48} />
                <View style={styles.flex}>
                  <Txt v="name">{m.fullName}</Txt>
                  <Txt v="meta" color={C.textMuted}>
                    {t("groups.pres_abs_spoken", { present: m.totalPresences, absent: m.totalAbsences })}
                  </Txt>
                  {m.isNewClient ? <AqaTag label={t("common.new")} tone="primary" /> : null}
                </View>
                {/* Amber under 75% attendance. */}
                <Txt v="stat" color={m.attendanceRate >= 75 ? C.text : C.warning} style={styles.numbers}>
                  {formatRate(m)}
                </Txt>
              </AqaRow>
            ))
          : sessions.map((s) => (
              <AqaRow
                key={s.id}
                onPress={() => router.push(`/sessions/${s.id}`)}
                accessibilityLabel={`${t("today.open_attendance")}: ${formatDay(s.sessionDate, locale, "long")}, ${s.startTime} - ${s.endTime}`}
              >
                <View style={styles.flex}>
                  <Txt v="name">{formatDay(s.sessionDate, locale, "long")}</Txt>
                  <Txt v="meta" color={s.isCancelled ? C.danger : s.isCompleted ? C.success : C.textMuted}>
                    {s.isCancelled
                      ? t("session.status_cancelled")
                      : s.isCompleted
                        ? t("session.status_completed")
                        : s.pool}
                  </Txt>
                </View>
                <Txt v="stat" style={styles.numbers}>
                  {formatTimeRange(s.startTime, s.endTime)}
                </Txt>
                <ForwardIcon />
              </AqaRow>
            ))}

        {activeTab === 0 && members.length === 0 ? (
          <AqaEmpty icon="people-outline" text={t("groups.empty_roster")} />
        ) : null}
        {activeTab === 1 && sessions.length === 0 ? (
          <AqaEmpty icon="calendar-clear-outline" text={t("groups.empty_sessions")} />
        ) : null}
      </ScrollView>
    </AqaScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  numbers: { fontVariant: ["tabular-nums"] },
  staff: { paddingHorizontal: 16, paddingVertical: 8 },
});
