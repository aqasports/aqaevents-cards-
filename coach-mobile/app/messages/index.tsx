import React, { useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Platform, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { coachApiClient, CoachApiError } from "../../src/api/client";
import {
  AqaBottomBar,
  AqaButton,
  AqaChips,
  AqaEmpty,
  AqaLoadError,
  AqaLoading,
  AqaNotice,
  AqaScreen,
  AqaScreenHeader,
  Icon,
  Txt,
} from "../../src/components/AqaUi";
import { threadKindKey, ThreadPicture, threadTitle } from "../../src/components/ThreadLook";
import type { ChatThreadSummary } from "../../src/contract";
import { formatChatStamp } from "../../src/i18n/format";
import { toast } from "../../src/social";
import { useCoachStore } from "../../src/state/CoachStore";
import { AqaTokens, aqaColors as C } from "../../src/theme/tokens";

type Filter = "all" | "coaches" | "groups" | "families";
const IN_FILTER: Record<Filter, ReadonlyArray<ChatThreadSummary["kind"]>> = {
  all: ["group", "direct", "coach_direct", "coaches"],
  coaches: ["coaches", "coach_direct"],
  groups: ["group"],
  families: ["direct"],
};

/**
 * The coach's conversations: the room of all coaches, other coaches, the team thread of each group
 * and the families. Fetched on open (2-minute gate), on pull-to-refresh
 * and when a message push arrives. No polling.
 */
export default function MessagesScreen() {
  const router = useRouter();
  const { t, user, chatThreads, isLoadingChat, chatLoadFailed, loadChatThreads } = useCoachStore();
  const [openingKey, setOpeningKey] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<Filter>("all");

  useEffect(() => {
    void loadChatThreads(chatThreads === null);
    // Once per visit; the store applies the 2-minute gate.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const open = async (thread: ChatThreadSummary) => {
    if (openingKey) return;
    if (thread.threadId) {
      router.push(`/messages/${thread.threadId}`);
      return;
    }
    if (thread.kind !== "coaches" && !thread.groupId) return;
    setOpeningKey(thread.key);
    try {
      const threadId = await coachApiClient.openChatThread(
        thread.kind === "coaches" ? { room: "coaches" } : { groupId: thread.groupId! }
      );
      router.push(`/messages/${threadId}`);
    } catch (err) {
      toast(err instanceof CoachApiError && err.isNetworkError ? t("messages.offline") : t("messages.open_error"), "bad");
    } finally {
      setOpeningKey(null);
    }
  };

  const renderItem = ({ item }: { item: ChatThreadSummary }) => {
    const title = threadTitle(item, t);
    const kindLabel = t(threadKindKey(item.kind));
    const when = item.lastMessageAt ? formatChatStamp(item.lastMessageAt) : t("messages.no_message_yet");
    const label = [
      title,
      kindLabel,
      item.isLocked ? t("messages.locked_short") : null,
      item.unread ? t("messages.unread") : null,
      when,
    ]
      .filter(Boolean)
      .join(", ");
    const busy = openingKey === item.key;
    return (
      <Pressable
        onPress={() => void open(item)}
        disabled={Boolean(openingKey)}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ busy, disabled: Boolean(openingKey) && !busy }}
        android_ripple={{ color: C.rippleLight }}
        style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}
      >
        <ThreadPicture kind={item.kind} title={title} photoUrl={item.photoUrl} on={item.unread} />
        <View style={styles.flex} importantForAccessibility="no-hide-descendants">
          <Txt v="name">{title}</Txt>
          <View style={styles.line}>
            <Txt v="meta" color={C.textMuted}>
              {kindLabel}
            </Txt>
            {item.isLocked ? <Icon name="lock-closed" size={14} /> : null}
          </View>
        </View>
        <View style={styles.end} importantForAccessibility="no-hide-descendants">
          {busy ? (
            <ActivityIndicator size="small" color={C.primary} />
          ) : (
            <>
              <Txt v="meta" color={item.unread ? C.primary : C.textMuted}>
                {when}
              </Txt>
              {item.unread ? <View style={styles.dot} /> : null}
            </>
          )}
        </View>
      </Pressable>
    );
  };

  const firstLoad = chatThreads === null;

  return (
    <AqaScreen>
      <AqaScreenHeader title={t("messages.title")} />
      <AqaChips
        label={t("messages.filter")}
        value={filter}
        onChange={(key) => setFilter(key as Filter)}
        options={(["all", "coaches", "groups", "families"] as const).map((key) => ({ key, label: t(`messages.filter_${key}`) }))}
      />
      {firstLoad && chatLoadFailed && !isLoadingChat ? (
        <AqaLoadError text={t("messages.load_error")} onRetry={() => void loadChatThreads(true)} />
      ) : firstLoad ? (
        <AqaLoading />
      ) : (
        <FlatList
          style={styles.flex}
          data={(chatThreads ?? []).filter((thread) => IN_FILTER[filter].includes(thread.kind))}
          keyExtractor={(thread) => thread.key}
          renderItem={renderItem}
          ListHeaderComponent={
            chatLoadFailed ? (
              <AqaNotice icon="cloud-offline-outline" tone="danger" text={t("messages.load_error")} />
            ) : undefined
          }
          ListEmptyComponent={<AqaEmpty icon="chatbubbles-outline" text={t(filter === "all" ? "messages.empty" : "messages.empty_filter")} />}
          ListFooterComponent={
            // Neither notifications nor pulling down exist on Windows.
            Platform.OS === "web" ? undefined : (
              <Txt v="meta" color={C.textMuted} style={styles.footer}>
                {t("messages.footer_hint")}
              </Txt>
            )
          }
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                void loadChatThreads(true).finally(() => setRefreshing(false));
              }}
              tintColor={C.primary}
              colors={[C.primary]}
              progressBackgroundColor={C.surfaceControl}
            />
          }
        />
      )}
      <AqaBottomBar>
        {user && !user.isAssistant ? (
          <AqaButton kind="secondary" icon="megaphone-outline" label={t("yell.title")} onPress={() => router.push("/messages/yell")} style={styles.flex} />
        ) : null}
        <AqaButton icon="create-outline" label={t("messages.new")} onPress={() => router.push("/messages/new")} style={styles.flex} />
      </AqaBottomBar>
    </AqaScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  line: { flexDirection: "row", alignItems: "center", gap: 6 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: AqaTokens.spacing.sm,
    minHeight: 68,
    paddingHorizontal: AqaTokens.spacing.md,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
  },
  end: { alignItems: "flex-end", gap: 6 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: C.primary },
  footer: { textAlign: "center", padding: AqaTokens.spacing.lg },
});
