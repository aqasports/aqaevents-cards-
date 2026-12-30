import React, { useCallback, useState } from "react";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import {
  AqaAmbientBackground,
  AqaEmptyState,
  AqaErrorBanner,
  AqaIslandButton,
  Txt,
} from "../../src/components/AqaUi";
import { MemberApiError, memberApiClient } from "../../src/api/client";
import type { ChatThreadSummary } from "../../src/contract";
import { formatChatStamp } from "../../src/i18n/format";
import { useMemberStore } from "../../src/state/MemberStore";
import { AqaTokens, aqaColors } from "../../src/theme/tokens";

/** Conversations: the team thread of each group and, when enabled, one per swimmer and coach. */
export default function ChatScreen() {
  const { t, account, chatThreads, isLoadingChat, chatError, loadChatThreads } = useMemberStore();
  const router = useRouter();
  const [openingKey, setOpeningKey] = useState<string | null>(null);
  const [openError, setOpenError] = useState<string | null>(null);
  const severalSwimmers = (account?.swimmers.length ?? 0) > 1;

  useFocusEffect(
    useCallback(() => {
      void loadChatThreads(false);
    }, [loadChatThreads])
  );

  const open = async (thread: ChatThreadSummary) => {
    setOpenError(null);
    if (thread.threadId) {
      router.push(`/chat/${thread.threadId}`);
      return;
    }
    setOpeningKey(thread.key);
    try {
      const threadId = await memberApiClient.openChatThread(
        thread.kind === "group" && thread.groupId
          ? { groupId: thread.groupId }
          : { swimmerId: thread.swimmerId ?? "", coachId: thread.coachId ?? "" }
      );
      void loadChatThreads(true);
      router.push(`/chat/${threadId}`);
    } catch (err) {
      setOpenError(t(`errors.${err instanceof MemberApiError ? err.code : "SERVER_ERROR"}`));
    } finally {
      setOpeningKey(null);
    }
  };

  const subtitle = (thread: ChatThreadSummary) => {
    if (thread.kind === "direct") return t("chat.coach_thread", { name: thread.swimmerFirstName ?? "" });
    return severalSwimmers && thread.swimmerFirstName
      ? t("chat.group_thread_for", { name: thread.swimmerFirstName })
      : t("chat.group_thread");
  };

  const renderItem = ({ item }: { item: ChatThreadSummary }) => {
    const when = item.lastMessageAt ? formatChatStamp(item.lastMessageAt) : t("chat.no_message_yet");
    const accent = item.unread ? aqaColors.primary : aqaColors.textMuted;
    return (
      <Pressable
        onPress={() => void open(item)}
        disabled={openingKey !== null}
        accessibilityRole="button"
        accessibilityLabel={[
          item.title,
          subtitle(item),
          item.unread ? t("chat.unread") : "",
          item.isLocked ? t("chat.locked_short") : "",
          when,
        ]
          .filter(Boolean)
          .join(", ")}
        accessibilityState={{ busy: openingKey === item.key, disabled: openingKey !== null }}
        android_ripple={{ color: aqaColors.rippleLight }}
        style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}
      >
        <View style={styles.icon}>
          <Ionicons name={item.kind === "group" ? "people" : "person"} size={22} color={accent} accessible={false} />
        </View>
        <View style={{ flex: 1 }}>
          <Txt v="name" numberOfLines={1}>
            {item.title}
          </Txt>
          <View style={styles.line}>
            <Txt v="meta" color={aqaColors.textMuted} numberOfLines={1} style={{ flexShrink: 1 }}>
              {subtitle(item)}
            </Txt>
            {item.isLocked ? (
              <Ionicons name="lock-closed" size={14} color={aqaColors.textMuted} accessible={false} />
            ) : null}
          </View>
        </View>
        <View style={styles.end}>
          {openingKey === item.key ? (
            <ActivityIndicator size="small" color={aqaColors.primary} />
          ) : (
            <>
              <Txt v="meta" color={accent}>
                {when}
              </Txt>
              {item.unread ? <View style={styles.dot} /> : null}
            </>
          )}
        </View>
      </Pressable>
    );
  };

  const error = openError ?? (chatError ? t(`errors.${chatError}`) : null);

  return (
    <AqaAmbientBackground>
      <FlatList
        data={chatThreads ?? []}
        keyExtractor={(thread) => thread.key}
        renderItem={renderItem}
        contentContainerStyle={{ paddingBottom: AqaTokens.spacing.xl }}
        ListHeaderComponent={
          error ? (
            <View style={styles.pad}>
              <AqaErrorBanner message={error} />
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          chatThreads ? (
            <AqaEmptyState icon="chatbubbles-outline" title={t("chat.empty_title")} body={t("chat.empty_body")} />
          ) : chatError && !isLoadingChat ? (
            <View style={styles.pad}>
              <AqaIslandButton label={t("common.retry")} icon="refresh" secondary onPress={() => void loadChatThreads(true)} />
            </View>
          ) : (
            <View style={styles.loading} accessible accessibilityLabel={t("common.loading")}>
              <ActivityIndicator size="large" color={aqaColors.primary} />
            </View>
          )
        }
        ListFooterComponent={
          <Txt v="meta" color={aqaColors.textMuted} style={styles.rules}>
            {t("chat.rules")}
          </Txt>
        }
        refreshControl={
          <RefreshControl
            refreshing={isLoadingChat && Boolean(chatThreads)}
            onRefresh={() => void loadChatThreads(true)}
            tintColor={aqaColors.accent}
            colors={[aqaColors.primary]}
            progressBackgroundColor={aqaColors.surface}
          />
        }
      />
    </AqaAmbientBackground>
  );
}

const styles = StyleSheet.create({
  pad: { paddingHorizontal: AqaTokens.spacing.md, paddingBottom: AqaTokens.spacing.sm },
  loading: { paddingVertical: AqaTokens.spacing.xl, alignItems: "center" },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 68,
    paddingHorizontal: AqaTokens.spacing.md,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: aqaColors.border,
  },
  icon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: aqaColors.surfaceControl,
  },
  line: { flexDirection: "row", alignItems: "center", gap: 6 },
  end: { alignItems: "flex-end", gap: 6, maxWidth: 120 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: aqaColors.primary },
  rules: { padding: AqaTokens.spacing.lg, textAlign: "center" },
});
