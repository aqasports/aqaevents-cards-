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
  AqaScreenTitle,
} from "../../src/components/AqaUi";
import { MemberApiError, memberApiClient } from "../../src/api/client";
import type { ChatThreadSummary } from "../../src/contract";
import { formatClock, formatDate } from "../../src/i18n/format";
import { useMemberStore } from "../../src/state/MemberStore";
import { AqaTokens, aqaColors, aqaFonts } from "../../src/theme/tokens";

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
            progressBackgroundColor={aqaColors.surface}
          />
        }
      >
        <AqaScreenTitle title={t("chat.title")} />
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
          <AqaDoubleBezelCard style={styles.card} padding={0}>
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
                  style={({ pressed }) => [
                    styles.row,
                    idx > 0 && styles.rowDivider,
                    thread.isLocked && styles.rowLocked,
                    pressed && { opacity: 0.82 },
                  ]}
                >
                  {thread.unread ? <View style={styles.unreadBar} /> : null}
                  <View style={[styles.avatar, thread.unread && styles.avatarUnread]}>
                    <Ionicons
                      name={thread.kind === "group" ? "people" : "person"}
                      size={AqaTokens.icon.md}
                      color={thread.isLocked ? aqaColors.textLight : aqaColors.accent}
                      accessible={false}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.title} numberOfLines={1}>
                      {thread.title}
                    </Text>
                    <Text style={styles.muted} numberOfLines={1}>
                      {subtitle(thread)}
                    </Text>
                  </View>
                  <View style={styles.trailing}>
                    <Text style={[styles.when, thread.unread && styles.whenUnread]} numberOfLines={1}>
                      {when}
                    </Text>
                    {openingKey === thread.key ? (
                      <ActivityIndicator size="small" color={aqaColors.accent} />
                    ) : thread.unread ? (
                      <View style={styles.unreadDot} accessible={false} />
                    ) : thread.isLocked ? (
                      <Ionicons name="lock-closed" size={AqaTokens.icon.sm} color={aqaColors.textLight} accessible={false} />
                    ) : null}
                  </View>
                </Pressable>
              );
            })}
          </AqaDoubleBezelCard>
        )}

        <View style={styles.rulesRow}>
          <Ionicons name="information-circle-outline" size={AqaTokens.icon.md} color={aqaColors.textLight} accessible={false} />
          <Text style={styles.rules}>{t("chat.rules")}</Text>
        </View>
      </ScrollView>
    </AqaAmbientBackground>
  );
}

const F = aqaFonts;

const styles = StyleSheet.create({
  content: {
    padding: AqaTokens.spacing.md,
    paddingBottom: AqaTokens.spacing.xl,
  },
  card: {
    marginTop: AqaTokens.spacing.sm,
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
    minHeight: AqaTokens.touch.min + 24,
    paddingHorizontal: AqaTokens.spacing.sm,
    paddingVertical: 10,
  },
  rowDivider: {
    borderTopWidth: 1,
    borderTopColor: aqaColors.borderSubtle,
  },
  rowLocked: {
    opacity: 0.6,
  },
  unreadBar: {
    position: "absolute",
    start: 0,
    top: 0,
    bottom: 0,
    width: 3,
    backgroundColor: aqaColors.accent,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: AqaTokens.radii.sm,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: aqaColors.surfaceControl,
    borderWidth: 1,
    borderColor: aqaColors.borderSubtle,
  },
  avatarUnread: {
    backgroundColor: aqaColors.accentTint,
    borderColor: aqaColors.borderAccent,
  },
  title: {
    color: aqaColors.textPrimary,
    fontFamily: F.display,
    fontSize: AqaTokens.fontSize.title,
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  muted: {
    color: aqaColors.textMuted,
    fontFamily: F.body,
    fontSize: AqaTokens.fontSize.label,
    marginTop: 1,
  },
  trailing: {
    alignItems: "flex-end",
    gap: 6,
    maxWidth: 96,
  },
  when: {
    color: aqaColors.textLight,
    fontFamily: F.displaySemi,
    fontSize: AqaTokens.fontSize.caption,
    letterSpacing: 0.4,
    fontVariant: ["tabular-nums"],
  },
  whenUnread: {
    color: aqaColors.accent,
  },
  unreadDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: aqaColors.accent,
  },
  rulesRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: AqaTokens.spacing.xs,
    marginTop: AqaTokens.spacing.lg,
    paddingHorizontal: AqaTokens.spacing.xxs,
  },
  rules: {
    flex: 1,
    color: aqaColors.textMuted,
    fontFamily: F.body,
    fontSize: AqaTokens.fontSize.label,
    lineHeight: 19,
  },
});
