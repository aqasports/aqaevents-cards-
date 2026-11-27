import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { coachApiClient, CoachApiError } from "../../src/api/client";
import { AqaAmbientBackground, AqaIslandButton, AqaScreenHeader } from "../../src/components/AqaUi";
import type { ChatThreadSummary } from "../../src/contract";
import { formatChatStamp } from "../../src/i18n/format";
import { useCoachStore } from "../../src/state/CoachStore";
import { AqaTokens, aqaColors } from "../../src/theme/tokens";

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
        android_ripple={{ color: aqaColors.rippleLight }}
        style={({ pressed }) => [styles.row, item.unread && styles.rowUnread, pressed && { opacity: 0.85 }]}
      >
        <View style={[styles.avatar, isGroup ? styles.avatarGroup : styles.avatarFamily]} importantForAccessibility="no-hide-descendants">
          <Ionicons
            name={isGroup ? "people" : "person"}
            size={AqaTokens.icon.md}
            color={isGroup ? aqaColors.accent : aqaColors.warning}
          />
        </View>
        <View style={styles.rowText} importantForAccessibility="no-hide-descendants">
          <Text numberOfLines={1} style={[styles.title, item.unread && styles.titleUnread]}>
            {item.title}
          </Text>
          <View style={styles.metaRow}>
            <Text numberOfLines={1} style={styles.kind}>
              {kindLabel}
            </Text>
            {item.isLocked ? (
              <Ionicons name="lock-closed" size={12} color={aqaColors.textMuted} accessible={false} />
            ) : null}
          </View>
        </View>
        <View style={styles.rowEnd} importantForAccessibility="no-hide-descendants">
          {busy ? (
            <ActivityIndicator size="small" color={aqaColors.accent} />
          ) : (
            <>
              <Text style={[styles.when, item.unread && { color: aqaColors.accent }]}>{when}</Text>
              {item.unread ? <View style={styles.dot} /> : null}
            </>
          )}
        </View>
      </Pressable>
    );
  };

  const firstLoad = chatThreads === null;

  return (
    <AqaAmbientBackground showOceanImage={false}>
      <AqaScreenHeader title={t("messages.title")} subtitle={t("messages.subtitle")} />
      {firstLoad && isLoadingChat ? (
        <View style={styles.centered} accessible accessibilityLabel={t("common.loading")}>
          <ActivityIndicator size="large" color={aqaColors.primary} />
        </View>
      ) : firstLoad && chatLoadFailed ? (
        <View style={styles.centered}>
          <Text style={styles.emptyText}>{t("messages.load_error")}</Text>
          <AqaIslandButton
            label={t("common.retry")}
            icon="refresh"
            onPress={() => void loadChatThreads(true)}
            style={styles.retry}
          />
        </View>
      ) : (
        <FlatList
          data={chatThreads ?? []}
          keyExtractor={(thread) => thread.key}
          renderItem={renderItem}
          contentContainerStyle={styles.list}
          ListHeaderComponent={
            chatLoadFailed ? <Text style={styles.staleText}>{t("messages.load_error")}</Text> : undefined
          }
          ListEmptyComponent={
            <View style={styles.empty}>
              <Ionicons name="chatbubbles-outline" size={36} color={aqaColors.textMuted} accessible={false} />
              <Text style={styles.emptyText}>{t("messages.empty")}</Text>
            </View>
          }
          ListFooterComponent={<Text style={styles.footer}>{t("messages.footer_hint")}</Text>}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                void loadChatThreads(true).finally(() => setRefreshing(false));
              }}
              tintColor={aqaColors.accent}
            />
          }
        />
      )}
    </AqaAmbientBackground>
  );
}

const styles = StyleSheet.create({
  centered: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: AqaTokens.spacing.lg,
    gap: AqaTokens.spacing.md,
  },
  retry: {
    alignSelf: "stretch",
    maxWidth: 320,
    width: "100%",
  },
  list: {
    padding: AqaTokens.spacing.md,
    gap: AqaTokens.spacing.xs,
    flexGrow: 1,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: AqaTokens.spacing.sm,
    minHeight: 64,
    paddingHorizontal: AqaTokens.spacing.sm,
    paddingVertical: AqaTokens.spacing.xs,
    borderRadius: AqaTokens.radii.md,
    borderWidth: 1,
    borderColor: aqaColors.borderSubtle,
    backgroundColor: aqaColors.surfaceRaised,
  },
  rowUnread: {
    borderColor: aqaColors.borderAccent,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
  },
  avatarGroup: {
    backgroundColor: aqaColors.accentTint,
    borderColor: aqaColors.borderAccent,
  },
  avatarFamily: {
    backgroundColor: aqaColors.statusWarningSoft,
    borderColor: "rgba(245, 158, 11, 0.4)",
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
  title: {
    color: aqaColors.textPrimary,
    fontSize: AqaTokens.fontSize.bodyLarge,
    fontWeight: "600",
  },
  titleUnread: {
    fontWeight: "800",
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  kind: {
    color: aqaColors.textMuted,
    fontSize: AqaTokens.fontSize.caption,
  },
  rowEnd: {
    alignItems: "flex-end",
    gap: 6,
    minWidth: 56,
  },
  when: {
    color: aqaColors.textLight,
    fontSize: AqaTokens.fontSize.caption,
    fontVariant: ["tabular-nums"],
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: aqaColors.accent,
  },
  empty: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: AqaTokens.spacing.sm,
    paddingVertical: AqaTokens.spacing.xl,
  },
  emptyText: {
    color: aqaColors.textMuted,
    fontSize: AqaTokens.fontSize.body,
    textAlign: "center",
    lineHeight: 22,
    maxWidth: 320,
  },
  staleText: {
    color: aqaColors.dangerText,
    fontSize: AqaTokens.fontSize.caption,
    textAlign: "center",
    marginBottom: AqaTokens.spacing.xs,
  },
  footer: {
    color: aqaColors.textLight,
    fontSize: AqaTokens.fontSize.caption,
    textAlign: "center",
    marginTop: AqaTokens.spacing.md,
    lineHeight: 18,
  },
});
