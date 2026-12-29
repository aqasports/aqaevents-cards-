import React, { useEffect, useState } from "react";
import { ActivityIndicator, Alert, FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { coachApiClient, CoachApiError } from "../../src/api/client";
import {
  AqaEmpty,
  AqaLoadError,
  AqaLoading,
  AqaNotice,
  AqaScreen,
  AqaScreenHeader,
  Icon,
  Txt,
} from "../../src/components/AqaUi";
import type { ChatThreadSummary } from "../../src/contract";
import { formatChatStamp } from "../../src/i18n/format";
import { useCoachStore } from "../../src/state/CoachStore";
import { AqaTokens, aqaColors as C } from "../../src/theme/tokens";

/**
 * The coach's conversations: the team thread of each group they coach and, when family threads are
 * on, one thread per swimmer whose family wrote. Fetched on open (2-minute gate), on pull-to-refresh
 * and when a message push arrives. No polling.
 */
export default function MessagesScreen() {
  const router = useRouter();
  const { t, chatThreads, isLoadingChat, chatLoadFailed, loadChatThreads } = useCoachStore();
  const [openingKey, setOpeningKey] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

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
    if (!thread.groupId) return;
    setOpeningKey(thread.key);
    try {
      const threadId = await coachApiClient.openChatThread({ groupId: thread.groupId });
      router.push(`/messages/${threadId}`);
    } catch (err) {
      Alert.alert(
        t("common.error"),
        err instanceof CoachApiError && err.isNetworkError ? t("messages.offline") : t("messages.open_error")
      );
    } finally {
      setOpeningKey(null);
    }
  };

  const renderItem = ({ item }: { item: ChatThreadSummary }) => {
    const isGroup = item.kind === "group";
    const kindLabel = isGroup ? t("messages.kind_group") : t("messages.kind_family");
    const when = item.lastMessageAt ? formatChatStamp(item.lastMessageAt) : t("messages.no_message_yet");
    const label = [
      item.title,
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
        <View style={styles.icon} importantForAccessibility="no-hide-descendants">
          <Icon name={isGroup ? "people" : "person"} color={item.unread ? C.primary : C.textMuted} />
        </View>
        <View style={styles.flex} importantForAccessibility="no-hide-descendants">
          <Txt v="name">{item.title}</Txt>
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
      <AqaScreenHeader title={t("messages.title")} subtitle={t("messages.subtitle")} />
      {firstLoad && chatLoadFailed && !isLoadingChat ? (
        <AqaLoadError text={t("messages.load_error")} onRetry={() => void loadChatThreads(true)} />
      ) : firstLoad ? (
        <AqaLoading />
      ) : (
        <FlatList
          data={chatThreads ?? []}
          keyExtractor={(thread) => thread.key}
          renderItem={renderItem}
          ListHeaderComponent={
            chatLoadFailed ? (
              <AqaNotice icon="cloud-offline-outline" tone="danger" text={t("messages.load_error")} />
            ) : undefined
          }
          ListEmptyComponent={<AqaEmpty icon="chatbubbles-outline" text={t("messages.empty")} />}
          ListFooterComponent={
            <Txt v="meta" color={C.textMuted} style={styles.footer}>
              {t("messages.footer_hint")}
            </Txt>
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
  icon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: C.surfaceControl,
  },
  end: { alignItems: "flex-end", gap: 6 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: C.primary },
  footer: { textAlign: "center", padding: AqaTokens.spacing.lg },
});
