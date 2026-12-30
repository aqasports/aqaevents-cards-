import React, { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { coachApiClient, CoachApiError } from "../api/client";
import type { Yell } from "../contract/feed-contract";
import { formatDay, formatTimeRange } from "../i18n/format";
import { YellBanner } from "../social";
import { useCoachStore } from "../state/CoachStore";
import { AqaTokens as T, aqaColors as C } from "../theme/tokens";
import { AqaButton, AqaEmpty, AqaIconButton, AqaNotice, AqaSheet, AqaTag, ForwardIcon, Icon, pressedStyle, Txt } from "./AqaUi";

const GUTTER = T.spacing.md;

/** Header of the tabs: the screen's name, refresh, messages and notifications. */
export function AqaTabHeader({ title, subtitle }: { title: string; subtitle?: string }) {
  const { bootstrap, notifySettings, outboxItems, rejectedItems, isRefreshing, t, refreshWorkspace, hasUnreadChat } =
    useCoachStore();
  const [notifOpen, setNotifOpen] = useState(false);
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const alertCount =
    (bootstrap?.coachNotifications ?? []).filter((n) => !notifySettings.dismissedIds.includes(n.id)).length +
    (bootstrap?.pendingRequests ?? []).filter((r) => r.isIncomingRequest).length;
  const syncNotes = [
    rejectedItems.length > 0 ? t("common.rejected_sync", { count: rejectedItems.length }) : null,
    outboxItems.length > 0 ? t("common.pending_sync", { count: outboxItems.length }) : null,
  ].filter(Boolean);

  const reply = async (yell: Yell) => {
    const threadId = await coachApiClient.openChatThread({ coachId: yell.coachId });
    router.push(`/messages/${threadId}`);
  };

  return (
    <View style={{ paddingTop: insets.top }}>
      <View style={styles.tabHeader}>
        <View style={styles.flex}>
          <Txt v="screen" numberOfLines={1} adjustsFontSizeToFit accessibilityRole="header">
            {title}
          </Txt>
          {subtitle ? (
            <Txt v="meta" color={C.textMuted} numberOfLines={1}>
              {subtitle}
            </Txt>
          ) : null}
        </View>
        <AqaIconButton icon="refresh" label={t("common.refresh")} busy={isRefreshing} onPress={() => void refreshWorkspace()} />
        <AqaIconButton
          icon={hasUnreadChat ? "chatbubbles" : "chatbubbles-outline"}
          label={hasUnreadChat ? `${t("messages.title")}, ${t("messages.unread")}` : t("messages.title")}
          onPress={() => router.push("/messages")}
        >
          {hasUnreadChat ? <View style={styles.dot} /> : null}
        </AqaIconButton>
        <AqaIconButton
          icon={alertCount > 0 ? "notifications" : "notifications-outline"}
          label={
            alertCount > 0
              ? `${t("header.notifications")}, ${t("header.notifications_count", { count: alertCount })}`
              : t("header.notifications")
          }
          onPress={() => setNotifOpen(true)}
        >
          {alertCount > 0 ? (
            <View style={styles.count}>
              <Txt v="tiny" color={C.onPrimary}>
                {alertCount > 99 ? "99+" : alertCount}
              </Txt>
            </View>
          ) : null}
        </AqaIconButton>
      </View>

      {/* Work saved on the phone but not on the server is worth a line on every tab. */}
      {syncNotes.length > 0 ? (
        <Pressable
          onPress={() => router.navigate("/profile")}
          accessibilityRole="button"
          accessibilityLabel={syncNotes.join(", ")}
          style={({ pressed }) => [
            styles.notice,
            { backgroundColor: rejectedItems.length > 0 ? C.dangerSoft : C.warningSoft },
            pressedStyle(pressed),
          ]}
        >
          <Icon name="cloud-offline-outline" color={rejectedItems.length > 0 ? C.danger : C.warning} />
          <Txt v="strong" color={rejectedItems.length > 0 ? C.danger : C.warning} style={styles.flex}>
            {syncNotes.join(" · ")}
          </Txt>
          <ForwardIcon color={rejectedItems.length > 0 ? C.danger : C.warning} />
        </Pressable>
      ) : null}

      <YellBanner yells={bootstrap?.yells ?? []} onReply={reply} />

      <NotificationSheet visible={notifOpen} onClose={() => setNotifOpen(false)} />
    </View>
  );
}

/** Reminds the head coach that only some groups are listed, and leads to the choice. */
export function AqaScopeLine() {
  const { groupScope, bootstrap, user, t } = useCoachStore();
  const router = useRouter();
  if (!groupScope) return null;
  const names = [
    ...(user && groupScope.includes(user.coachId) ? [t("scope.mine")] : []),
    ...(bootstrap?.allCoaches ?? []).filter((c) => c.id !== user?.coachId && groupScope.includes(c.id)).map((c) => c.name),
  ].join(", ");
  return (
    <Pressable
      onPress={() => router.navigate("/profile")}
      accessibilityRole="button"
      accessibilityLabel={`${t("scope.title")}: ${names}`}
      style={({ pressed }) => [styles.scope, pressedStyle(pressed)]}
    >
      <Icon name="filter" size={T.icon.sm} color={C.primary} />
      <Txt v="label" color={C.primary} numberOfLines={1} style={styles.flex}>
        {names}
      </Txt>
      <ForwardIcon size={T.icon.sm} color={C.primary} />
    </Pressable>
  );
}

function NotificationSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const {
    bootstrap,
    notifySettings,
    locale,
    t,
    refreshWorkspace,
    dismissNotification,
    dismissAllNotifications,
    sendTestLocalNotification,
  } = useCoachStore();

  const notifs = (bootstrap?.coachNotifications ?? []).filter((n) => !notifySettings.dismissedIds.includes(n.id));
  const requests = (bootstrap?.pendingRequests ?? []).filter((r) => r.isIncomingRequest);
  const announcement =
    typeof bootstrap?.appConfig?.announcement === "string" ? bootstrap.appConfig.announcement.trim() : "";

  // Said inside the sheet: a second box on top of an open sheet does not show on every phone.
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const respond = async (id: string, accept: boolean) => {
    setError(null);
    setBusyId(id);
    try {
      await coachApiClient.respondReplacement(id, accept);
      await refreshWorkspace();
    } catch (err) {
      setError(err instanceof Error && !(err instanceof CoachApiError && err.isNetworkError) ? err.message : t("messages.offline"));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <AqaSheet visible={visible} onClose={onClose} title={t("header.notifications")}>
      {error ? <AqaNotice icon="alert-circle" tone="danger" text={error} /> : null}
      <ScrollView style={{ flexGrow: 0 }}>
        {announcement ? (
          <View style={styles.sheetItem}>
            <Txt v="label" color={C.primary}>
              {t("notif.official_announcement")}
            </Txt>
            <Txt>{announcement}</Txt>
          </View>
        ) : null}

        {requests.map((rep) => (
          <View key={rep.id} style={styles.sheetItem}>
            <Txt v="strong">{t("notif.replacement_request", { name: rep.originalCoachName })}</Txt>
            <Txt v="meta" color={C.textMuted}>
              {rep.groupName} · {formatDay(rep.sessionDate, locale)} · {formatTimeRange(rep.startTime, rep.endTime)}
            </Txt>
            <View style={styles.pair}>
              <AqaButton kind="secondary" disabled={busyId !== null} label={t("replacements.decline")} onPress={() => void respond(rep.id, false)} style={styles.flex} />
              <AqaButton loading={busyId === rep.id} disabled={busyId !== null} label={t("replacements.accept")} onPress={() => void respond(rep.id, true)} style={styles.flex} />
            </View>
          </View>
        ))}

        {notifs.map((n) => (
          <View key={n.id} style={[styles.sheetItem, styles.row]}>
            <View style={styles.flex}>
              {n.isNewClient ? <AqaTag label={t("common.new")} tone="primary" /> : null}
              <Txt v="strong">{n.title}</Txt>
              {n.event || n.message ? (
                <Txt v="meta" color={C.textMuted}>
                  {n.event
                    ? t(n.event === "transfer" && !n.fromGroupName ? "notif.joined" : `notif.${n.event}`, { group: n.groupName, from: n.fromGroupName })
                    : n.message}
                </Txt>
              ) : null}
              {n.createdAt ? (
                <Txt v="meta" color={C.textMuted}>
                  {formatDay(n.createdAt, locale)}
                </Txt>
              ) : null}
            </View>
            <AqaIconButton icon="close" color={C.textMuted} label={`${t("notif.dismiss")}: ${n.title}`} onPress={() => void dismissNotification(n.id)} />
          </View>
        ))}

        {!announcement && requests.length === 0 && notifs.length === 0 ? (
          <AqaEmpty icon="notifications-off-outline" text={t("notif.empty")} />
        ) : null}
      </ScrollView>
      <View style={styles.pair}>
        <AqaButton kind="secondary" label={t("notif.test_short")} onPress={() => void sendTestLocalNotification()} style={styles.flex} />
        {notifs.length > 0 ? (
          <AqaButton
            kind="secondary"
            label={t("notif.clear_all")}
            onPress={() => void dismissAllNotifications(notifs.map((n) => n.id))}
            style={styles.flex}
          />
        ) : null}
      </View>
    </AqaSheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: "row", alignItems: "center", gap: T.spacing.sm },
  pair: { flexDirection: "row", gap: T.spacing.xs, marginTop: T.spacing.sm },
  scope: {
    flexDirection: "row",
    alignItems: "center",
    gap: T.spacing.xs,
    minHeight: T.touch.min,
    paddingHorizontal: T.spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
  },
  tabHeader: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 68,
    paddingStart: GUTTER,
    paddingEnd: 6,
    paddingVertical: 6,
  },
  dot: {
    position: "absolute",
    top: 11,
    end: 8,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: C.warning,
    borderWidth: 2,
    borderColor: C.background,
  },
  count: {
    position: "absolute",
    top: 5,
    end: 3,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: C.warning,
  },
  sheetItem: { gap: 2, paddingVertical: T.spacing.sm, borderBottomWidth: 1, borderBottomColor: C.border },
  notice: {
    flexDirection: "row",
    alignItems: "center",
    gap: T.spacing.xs,
    minHeight: T.touch.min,
    paddingHorizontal: GUTTER,
    paddingVertical: T.spacing.xs,
  },
});
