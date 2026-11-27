import React, { useCallback, useState } from "react";
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import {
  AqaAmbientBackground,
  AqaDoubleBezelCard,
  AqaEmptyState,
  AqaErrorBanner,
  AqaIslandButton,
  AqaSectionHeader,
} from "../../src/components/AqaUi";
import { MemberApiError, memberApiClient } from "../../src/api/client";
import type { ChatThreadSummary } from "../../src/contract";
import { formatClock, formatDate } from "../../src/i18n/format";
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

  return (
    <AqaAmbientBackground>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={isLoadingChat && Boolean(chatThreads)}
            onRefresh={() => void loadChatThreads(true)}
            tintColor={aqaColors.accent}
            colors={[aqaColors.primary]}
          />
        }
      >
        <AqaSectionHeader title={t("chat.title")} subtitle={t("chat.rules")} />
        {openError ? <AqaErrorBanner message={openError} /> : null}

        {!chatThreads ? (
          chatError ? (
            <AqaDoubleBezelCard style={styles.card}>
              <AqaErrorBanner message={t(`errors.${chatError}`)} />
              <AqaIslandButton
                label={t("common.retry")}
                icon="refresh"
                secondary
                onPress={() => void loadChatThreads(true)}
                style={styles.spacedTop}
              />
            </AqaDoubleBezelCard>
          ) : (
            <View style={styles.loading} accessible accessibilityLabel={t("common.loading")}>
              <ActivityIndicator size="large" color={aqaColors.primary} />
            </View>
          )
        ) : chatThreads.length === 0 ? (
          <AqaDoubleBezelCard style={styles.card}>
            <AqaEmptyState icon="chatbubbles-outline" title={t("chat.empty_title")} body={t("chat.empty_body")} />
          </AqaDoubleBezelCard>
        ) : (
          <AqaDoubleBezelCard style={styles.card} padding={6}>
            {chatThreads.map((thread, idx) => {
              const when = thread.lastMessageAt
                ? `${formatDate(thread.lastMessageAt)} ${formatClock(thread.lastMessageAt)}`
                : t("chat.no_message_yet");
              return (
                <Pressable
                  key={thread.key}
                  onPress={() => void open(thread)}
                  disabled={openingKey !== null}
                  accessibilityRole="button"
                  accessibilityLabel={[
                    thread.title,
                    subtitle(thread),
                    thread.unread ? t("chat.unread") : "",
                    thread.isLocked ? t("chat.locked_short") : "",
                  ]
                    .filter(Boolean)
                    .join(", ")}
                  android_ripple={{ color: aqaColors.rippleLight }}
                  style={({ pressed }) => [styles.row, idx > 0 && styles.rowDivider, pressed && { opacity: 0.82 }]}
                >
                  <View style={styles.avatar}>
                    <Ionicons
                      name={thread.kind === "group" ? "people" : "person"}
                      size={AqaTokens.icon.md}
                      color={aqaColors.accent}
                      accessible={false}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.title, thread.unread && styles.titleUnread]} numberOfLines={1}>
                      {thread.title}
                    </Text>
                    <Text style={styles.muted} numberOfLines={1}>
                      {subtitle(thread)}
                    </Text>
                    <Text style={styles.when}>{when}</Text>
                  </View>
                  {openingKey === thread.key ? (
                    <ActivityIndicator size="small" color={aqaColors.accent} />
                  ) : thread.unread ? (
                    <View style={styles.unreadDot} accessible={false} />
                  ) : thread.isLocked ? (
                    <Ionicons name="lock-closed" size={AqaTokens.icon.sm} color={aqaColors.textMuted} accessible={false} />
                  ) : null}
                </Pressable>
              );
            })}
          </AqaDoubleBezelCard>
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
  loading: {
    paddingVertical: AqaTokens.spacing.xl,
    alignItems: "center",
  },
  spacedTop: {
    marginTop: AqaTokens.spacing.sm,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: AqaTokens.spacing.sm,
    minHeight: AqaTokens.touch.min + 20,
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: aqaColors.borderSubtle,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: aqaColors.accentTint,
  },
  title: {
    color: aqaColors.textPrimary,
    fontSize: AqaTokens.fontSize.body,
    fontWeight: "700",
  },
  titleUnread: {
    fontWeight: "900",
  },
  muted: {
    color: aqaColors.textMuted,
    fontSize: AqaTokens.fontSize.label,
  },
  when: {
    color: aqaColors.textLight,
    fontSize: AqaTokens.fontSize.caption,
    marginTop: 2,
  },
  unreadDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: aqaColors.accent,
  },
});
