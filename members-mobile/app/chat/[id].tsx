import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  AppState,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AqaAmbientBackground, AqaErrorBanner, AqaScreenHeader } from "../../src/components/AqaUi";
import { MemberApiError, memberApiClient } from "../../src/api/client";
import { CHAT_MESSAGE_MAX, type ChatMessage, type ChatMessagesResponse } from "../../src/contract";
import { formatClock, formatDate } from "../../src/i18n/format";
import { useMemberStore } from "../../src/state/MemberStore";
import { AqaTokens, aqaColors, aqaFonts } from "../../src/theme/tokens";

// Returning to the app fetches new messages at most once every 2 minutes (no timer, no polling).
const FOREGROUND_REFRESH_MIN_MS = 120_000;

type LocalMessage = ChatMessage & {
  /** Set while a message typed here is not confirmed by the server. */
  local?: "sending" | "failed";
  clientMutationId?: string;
};

function newMutationId(): string {
  return `m-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** One conversation. New messages arrive on push, pull-to-refresh, or when the app comes back. */
export default function ChatThreadScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const threadId = String(id ?? "");
  const { t, chatPushVersion, markChatThreadRead, pushState } = useMemberStore();
  const insets = useSafeAreaInsets();

  const [meta, setMeta] = useState<Omit<ChatMessagesResponse, "messages"> | null>(null);
  const [messages, setMessages] = useState<LocalMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const fetchedAtRef = useRef(0);

  const errorText = useCallback(
    (err: unknown) => t(`errors.${err instanceof MemberApiError ? err.code : "SERVER_ERROR"}`),
    [t]
  );

  const newestServerAt = useCallback(
    (list: LocalMessage[]) => list.filter((m) => !m.local).reduce<string | null>((max, m) => (!max || m.createdAt > max ? m.createdAt : max), null),
    []
  );

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await memberApiClient.getChatMessages(threadId);
      fetchedAtRef.current = Date.now();
      const { messages: serverMessages, ...rest } = data;
      setMeta(rest);
      setMessages((prev) => [...serverMessages, ...prev.filter((m) => m.local)]);
      markChatThreadRead(threadId);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  }, [threadId, markChatThreadRead, errorText]);

  const loadNewer = useCallback(async () => {
    const after = newestServerAt(messages);
    if (!after) return loadAll();
    try {
      const data = await memberApiClient.getChatMessages(threadId, after);
      fetchedAtRef.current = Date.now();
      const { messages: newer, ...rest } = data;
      setMeta(rest);
      setMessages((prev) => {
        const known = new Set(prev.map((m) => m.id));
        return [...prev, ...newer.filter((m) => !known.has(m.id))];
      });
      setError(null);
      markChatThreadRead(threadId);
    } catch (err) {
      setError(errorText(err));
    }
  }, [messages, newestServerAt, loadAll, threadId, markChatThreadRead, errorText]);

  useEffect(() => {
    void loadAll();
    // Load once per conversation opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [threadId]);

  // A chat push for this conversation arrived.
  const pushVersion = chatPushVersion[threadId] ?? 0;
  useEffect(() => {
    if (pushVersion > 0) void loadNewer();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pushVersion]);

  // Back in the foreground: fetch new messages (2-minute gate).
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active" && Date.now() - fetchedAtRef.current >= FOREGROUND_REFRESH_MIN_MS) void loadNewer();
    });
    return () => sub.remove();
  }, [loadNewer]);

  const deliver = useCallback(
    async (localId: string, body: string, clientMutationId: string) => {
      setMessages((prev) => prev.map((m) => (m.id === localId ? { ...m, local: "sending" } : m)));
      try {
        const saved = await memberApiClient.sendChatMessage(threadId, { body, clientMutationId });
        setMessages((prev) => {
          const withoutLocal = prev.filter((m) => m.id !== localId && m.id !== saved.id);
          return [...withoutLocal, saved];
        });
        markChatThreadRead(threadId);
      } catch (err) {
        setMessages((prev) => prev.map((m) => (m.id === localId ? { ...m, local: "failed" } : m)));
        if (!(err instanceof MemberApiError && err.isNetworkError)) setError(errorText(err));
      }
    },
    [threadId, markChatThreadRead, errorText]
  );

  const send = () => {
    const body = draft.trim();
    if (!body) return;
    const clientMutationId = newMutationId();
    const localId = `local-${clientMutationId}`;
    setDraft("");
    setMessages((prev) => [
      ...prev,
      {
        id: localId,
        sender: { kind: "member", name: "", isParent: false, isMe: true },
        body,
        hidden: false,
        createdAt: new Date().toISOString(),
        local: "sending",
        clientMutationId,
      },
    ]);
    void deliver(localId, body, clientMutationId);
  };

  const report = (message: LocalMessage) => {
    if (message.local || message.sender.isMe || message.hidden) return;
    Alert.alert(t("chat.report_title"), t("chat.report_body"), [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("chat.report_confirm"),
        style: "destructive",
        onPress: () => {
          void memberApiClient
            .reportChatMessage(message.id)
            .then(() => Alert.alert(t("chat.report_title"), t("chat.report_done")))
            .catch((err) => setError(errorText(err)));
        },
      },
    ]);
  };

  // Newest at the bottom: an inverted list shows the end first and keeps it above the keyboard.
  const listData = useMemo(() => [...messages].reverse(), [messages]);

  const senderName = (m: LocalMessage) => {
    if (m.sender.kind === "staff") return "AQA";
    if (m.sender.kind === "coach") return t("chat.coach_name", { name: m.sender.name });
    return m.sender.isParent ? t("chat.parent_of", { name: m.sender.name }) : m.sender.name;
  };

  const renderItem = ({ item }: { item: LocalMessage }) => {
    const mine = item.sender.isMe;
    const when = `${formatDate(item.createdAt)} ${formatClock(item.createdAt)}`;
    const text = item.hidden ? t("chat.hidden") : item.body ?? "";
    return (
      <Pressable
        onLongPress={() => report(item)}
        onPress={item.local === "failed" && item.clientMutationId ? () => void deliver(item.id, item.body ?? "", item.clientMutationId!) : undefined}
        accessibilityRole={item.local === "failed" ? "button" : "text"}
        accessibilityLabel={`${mine ? t("chat.you") : senderName(item)}, ${when}, ${text}${
          item.local === "failed" ? `, ${t("chat.not_sent")}` : ""
        }`}
        accessibilityHint={!mine && !item.hidden ? t("chat.report_hint") : undefined}
        style={[styles.bubbleWrap, mine ? styles.mineWrap : styles.otherWrap]}
      >
        {!mine ? <Text style={styles.sender}>{senderName(item)}</Text> : null}
        <View
          style={[
            styles.bubble,
            mine ? styles.mineBubble : styles.otherBubble,
            item.sender.kind !== "member" && !mine && styles.staffBubble,
            item.hidden && styles.hiddenBubble,
          ]}
        >
          <Text style={[styles.body, item.hidden && styles.hiddenText]} selectable={!item.hidden}>
            {text}
          </Text>
        </View>
        <Text style={styles.meta}>
          {item.local === "sending"
            ? t("chat.sending")
            : item.local === "failed"
            ? t("chat.not_sent")
            : when}
        </Text>
      </Pressable>
    );
  };

  const canWrite = meta?.canWrite ?? false;

  return (
    <AqaAmbientBackground showOceanImage={false}>
      <AqaScreenHeader title={meta?.title ?? t("chat.title")} subtitle={meta?.kind === "group" ? t("chat.group_thread") : undefined} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        {error ? (
          <View style={styles.banner}>
            <AqaErrorBanner message={error} />
          </View>
        ) : null}
        {loading && messages.length === 0 ? (
          <View style={styles.loading} accessible accessibilityLabel={t("common.loading")}>
            <ActivityIndicator size="large" color={aqaColors.primary} />
          </View>
        ) : (
          <FlatList
            data={listData}
            inverted
            keyExtractor={(m) => m.id}
            renderItem={renderItem}
            contentContainerStyle={styles.list}
            ListFooterComponent={
              pushState !== "on" ? <Text style={styles.hint}>{t("chat.no_push_hint")}</Text> : undefined
            }
            ListEmptyComponent={<Text style={styles.hint}>{t("chat.empty_thread")}</Text>}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => {
                  setRefreshing(true);
                  void loadNewer().finally(() => setRefreshing(false));
                }}
                tintColor={aqaColors.accent}
              />
            }
          />
        )}

        {meta && !canWrite ? (
          <View style={[styles.lockedBar, { paddingBottom: Math.max(insets.bottom, 10) }]}>
            <Ionicons name="lock-closed" size={AqaTokens.icon.sm} color={aqaColors.textMuted} accessible={false} />
            <Text style={styles.lockedText}>{t("chat.locked")}</Text>
          </View>
        ) : meta ? (
          <View style={[styles.composer, { paddingBottom: Math.max(insets.bottom, 8) }]}>
            <TextInput
              value={draft}
              onChangeText={(v) => setDraft(v.slice(0, CHAT_MESSAGE_MAX))}
              placeholder={t("chat.placeholder")}
              placeholderTextColor={aqaColors.textLight}
              accessibilityLabel={t("chat.placeholder")}
              multiline
              style={styles.input}
            />
            <Pressable
              onPress={send}
              disabled={!draft.trim()}
              accessibilityRole="button"
              accessibilityLabel={t("chat.send")}
              accessibilityState={{ disabled: !draft.trim() }}
              style={({ pressed }) => [styles.sendButton, !draft.trim() && { opacity: 0.4 }, pressed && { opacity: 0.8 }]}
            >
              <Ionicons name="send" size={AqaTokens.icon.md} color={aqaColors.onPrimary} />
            </Pressable>
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </AqaAmbientBackground>
  );
}

const styles = StyleSheet.create({
  banner: {
    paddingHorizontal: AqaTokens.spacing.md,
  },
  loading: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  list: {
    padding: AqaTokens.spacing.md,
    gap: AqaTokens.spacing.sm,
  },
  hint: {
    color: aqaColors.textMuted,
    fontSize: AqaTokens.fontSize.caption,
    fontFamily: aqaFonts.body,
    textAlign: "center",
    marginVertical: AqaTokens.spacing.sm,
  },
  bubbleWrap: {
    maxWidth: "85%",
    gap: 2,
  },
  mineWrap: {
    alignSelf: "flex-end",
    alignItems: "flex-end",
  },
  otherWrap: {
    alignSelf: "flex-start",
    alignItems: "flex-start",
  },
  sender: {
    color: aqaColors.accent,
    fontSize: AqaTokens.fontSize.caption,
    fontFamily: aqaFonts.bodyBold,
  },
  bubble: {
    borderRadius: AqaTokens.radii.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
  },
  mineBubble: {
    backgroundColor: aqaColors.surfaceSelected,
    borderColor: aqaColors.borderAccent,
  },
  otherBubble: {
    backgroundColor: aqaColors.surfaceRaised,
    borderColor: aqaColors.borderSubtle,
  },
  staffBubble: {
    borderColor: "rgba(245, 158, 11, 0.5)",
  },
  hiddenBubble: {
    backgroundColor: aqaColors.surfaceSunken,
  },
  body: {
    color: aqaColors.textPrimary,
    fontSize: AqaTokens.fontSize.body,
    fontFamily: aqaFonts.body,
    lineHeight: 21,
  },
  hiddenText: {
    color: aqaColors.textMuted,
    fontStyle: "italic",
  },
  meta: {
    color: aqaColors.textLight,
    fontSize: AqaTokens.fontSize.caption,
    fontFamily: aqaFonts.body,
  },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: AqaTokens.spacing.xs,
    paddingHorizontal: AqaTokens.spacing.sm,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: aqaColors.borderSubtle,
    backgroundColor: aqaColors.shell,
  },
  input: {
    flex: 1,
    minHeight: AqaTokens.touch.min,
    maxHeight: 140,
    backgroundColor: aqaColors.surfaceSunken,
    color: aqaColors.textPrimary,
    borderRadius: AqaTokens.radii.md,
    borderWidth: 1,
    borderColor: aqaColors.borderSubtle,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: AqaTokens.fontSize.bodyLarge,
    fontFamily: aqaFonts.body,
  },
  sendButton: {
    width: AqaTokens.touch.min,
    height: AqaTokens.touch.min,
    borderRadius: AqaTokens.touch.min / 2,
    backgroundColor: aqaColors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  lockedBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: aqaColors.borderSubtle,
    backgroundColor: aqaColors.shell,
  },
  lockedText: {
    color: aqaColors.textMuted,
    fontSize: AqaTokens.fontSize.label,
    fontFamily: aqaFonts.body,
  },
});
