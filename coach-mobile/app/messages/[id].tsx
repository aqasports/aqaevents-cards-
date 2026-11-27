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
import { coachApiClient, CoachApiError } from "../../src/api/client";
import { AqaAmbientBackground, AqaScreenHeader } from "../../src/components/AqaUi";
import { CHAT_MESSAGE_MAX, type ChatMessage, type ChatMessagesResponse } from "../../src/contract";
import { formatChatStamp } from "../../src/i18n/format";
import { useCoachStore } from "../../src/state/CoachStore";
import { AqaTokens, aqaColors } from "../../src/theme/tokens";

// Returning to the app fetches new messages at most once every 2 minutes (no timer, no polling).
const FOREGROUND_REFRESH_MIN_MS = 120_000;

type LocalMessage = ChatMessage & {
  /** Set while a message typed here is not confirmed by the server. */
  local?: "sending" | "failed";
  clientMutationId?: string;
};

function newMutationId(): string {
  return `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function newestServerAt(list: LocalMessage[]): string | null {
  return list
    .filter((m) => !m.local)
    .reduce<string | null>((max, m) => (!max || m.createdAt > max ? m.createdAt : max), null);
}

/** One conversation. New messages arrive on push, pull-to-refresh, or when the app comes back. */
export default function CoachConversationScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const threadId = String(id ?? "");
  const { t, chatPushVersion, markChatThreadRead, setChatThreadLockedLocal } = useCoachStore();
  const insets = useSafeAreaInsets();

  const [meta, setMeta] = useState<Omit<ChatMessagesResponse, "messages"> | null>(null);
  const [messages, setMessages] = useState<LocalMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [lockBusy, setLockBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const fetchedAtRef = useRef(0);

  const errorText = useCallback(
    (err: unknown) => {
      if (err instanceof CoachApiError) {
        if (err.isNetworkError) return t("messages.offline");
        if (err.status === 404) return t("messages.not_found");
        if (err.status === 429) return t("messages.rate_limited");
      }
      return t("messages.error");
    },
    [t]
  );

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await coachApiClient.getChatMessages(threadId);
      fetchedAtRef.current = Date.now();
      const { messages: serverMessages, ...rest } = data;
      setMeta(rest);
      setMessages((prev) => [...serverMessages, ...prev.filter((m) => m.local)]);
      markChatThreadRead(threadId, newestServerAt(serverMessages));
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
      const data = await coachApiClient.getChatMessages(threadId, after);
      fetchedAtRef.current = Date.now();
      const { messages: newer, ...rest } = data;
      setMeta(rest);
      setMessages((prev) => {
        const known = new Set(prev.map((m) => m.id));
        return [...prev, ...newer.filter((m) => !known.has(m.id))];
      });
      setError(null);
      markChatThreadRead(threadId, newestServerAt(newer) ?? after);
    } catch (err) {
      setError(errorText(err));
    }
  }, [messages, loadAll, threadId, markChatThreadRead, errorText]);

  useEffect(() => {
    void loadAll();
    // Load once per conversation opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [threadId]);

  // A message push for this conversation arrived.
  const pushVersion = chatPushVersion[threadId] ?? 0;
  useEffect(() => {
    if (pushVersion > 0) void loadNewer();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pushVersion]);

  // Back in the foreground: fetch new messages (2-minute gate).
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active" && Date.now() - fetchedAtRef.current >= FOREGROUND_REFRESH_MIN_MS) {
        void loadNewer();
      }
    });
    return () => sub.remove();
  }, [loadNewer]);

  const deliver = useCallback(
    async (localId: string, body: string, clientMutationId: string) => {
      setMessages((prev) => prev.map((m) => (m.id === localId ? { ...m, local: "sending" } : m)));
      try {
        const saved = await coachApiClient.sendChatMessage(threadId, { body, clientMutationId });
        setMessages((prev) => {
          const withoutLocal = prev.filter((m) => m.id !== localId && m.id !== saved.id);
          return [...withoutLocal, saved];
        });
        markChatThreadRead(threadId, saved.createdAt);
      } catch (err) {
        setMessages((prev) => prev.map((m) => (m.id === localId ? { ...m, local: "failed" } : m)));
        if (!(err instanceof CoachApiError && err.isNetworkError)) setError(errorText(err));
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
        sender: { kind: "coach", name: "", isParent: false, isMe: true },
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
    Alert.alert(t("messages.report_title"), t("messages.report_body"), [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("messages.report_confirm"),
        style: "destructive",
        onPress: () => {
          void coachApiClient
            .reportChatMessage(message.id)
            .then(() => Alert.alert(t("messages.report_title"), t("messages.report_done")))
            .catch((err) => setError(errorText(err)));
        },
      },
    ]);
  };

  const toggleLock = () => {
    if (!meta || meta.kind !== "group" || lockBusy) return;
    const next = !meta.isLocked;
    Alert.alert(
      next ? t("messages.lock_title") : t("messages.unlock_title"),
      next ? t("messages.lock_body") : t("messages.unlock_body"),
      [
        { text: t("common.cancel"), style: "cancel" },
        {
          text: next ? t("messages.lock") : t("messages.unlock"),
          onPress: () => {
            setLockBusy(true);
            void coachApiClient
              .setChatThreadLocked(threadId, next)
              .then((isLocked) => {
                setMeta((prev) => (prev ? { ...prev, isLocked } : prev));
                setChatThreadLockedLocal(threadId, isLocked);
              })
              .catch((err) => setError(errorText(err)))
              .finally(() => setLockBusy(false));
          },
        },
      ]
    );
  };

  // Newest at the bottom: an inverted list shows the end first and keeps it above the keyboard.
  const listData = useMemo(() => [...messages].reverse(), [messages]);

  const senderName = (m: LocalMessage) => {
    if (m.sender.kind === "staff") return "AQA";
    if (m.sender.kind === "coach") return t("messages.coach_name", { name: m.sender.name });
    return m.sender.isParent ? t("messages.parent_of", { name: m.sender.name }) : m.sender.name;
  };

  const renderItem = ({ item }: { item: LocalMessage }) => {
    const mine = item.sender.isMe;
    const when = formatChatStamp(item.createdAt);
    const text = item.hidden ? t("messages.hidden") : item.body ?? "";
    const failed = item.local === "failed" && Boolean(item.clientMutationId);
    return (
      <Pressable
        onLongPress={() => report(item)}
        onPress={failed ? () => void deliver(item.id, item.body ?? "", item.clientMutationId!) : undefined}
        accessibilityRole={failed ? "button" : "text"}
        accessibilityLabel={`${mine ? t("messages.you") : senderName(item)}, ${when}, ${text}${
          item.local === "failed" ? `, ${t("messages.not_sent")}` : ""
        }`}
        accessibilityHint={
          failed ? t("messages.retry_hint") : !mine && !item.hidden ? t("messages.report_hint") : undefined
        }
        style={[styles.bubbleWrap, mine ? styles.mineWrap : styles.otherWrap]}
      >
        {!mine ? <Text style={[styles.sender, item.sender.kind !== "member" && styles.senderStaff]}>{senderName(item)}</Text> : null}
        <View
          style={[
            styles.bubble,
            mine ? styles.mineBubble : styles.otherBubble,
            item.sender.kind !== "member" && !mine && styles.staffBubble,
            item.hidden && styles.hiddenBubble,
            item.local === "failed" && styles.failedBubble,
          ]}
        >
          <Text style={[styles.body, item.hidden && styles.hiddenText]} selectable={!item.hidden}>
            {text}
          </Text>
        </View>
        <Text style={[styles.meta, item.local === "failed" && { color: aqaColors.dangerText }]}>
          {item.local === "sending"
            ? t("messages.sending")
            : item.local === "failed"
            ? t("messages.not_sent_tap")
            : when}
        </Text>
      </Pressable>
    );
  };

  const isGroup = meta?.kind === "group";
  const lockButton = isGroup ? (
    <Pressable
      onPress={toggleLock}
      disabled={lockBusy}
      accessibilityRole="button"
      accessibilityLabel={meta?.isLocked ? t("messages.unlock") : t("messages.lock")}
      accessibilityState={{ busy: lockBusy, disabled: lockBusy }}
      android_ripple={{ color: aqaColors.rippleLight, borderless: true }}
      style={({ pressed }) => [styles.headerBtn, meta?.isLocked && styles.headerBtnOn, pressed && { opacity: 0.8 }]}
    >
      {lockBusy ? (
        <ActivityIndicator size="small" color={aqaColors.accent} />
      ) : (
        <Ionicons
          name={meta?.isLocked ? "lock-closed" : "lock-open-outline"}
          size={AqaTokens.icon.md}
          color={meta?.isLocked ? aqaColors.warning : aqaColors.textMuted}
        />
      )}
    </Pressable>
  ) : undefined;

  return (
    <AqaAmbientBackground showOceanImage={false}>
      <AqaScreenHeader
        title={meta?.title ?? t("messages.title")}
        subtitle={meta ? (isGroup ? t("messages.kind_group") : t("messages.kind_family")) : undefined}
        rightSlot={lockButton}
      />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        {meta?.isLocked ? (
          <View style={styles.lockedBanner} accessible accessibilityRole="text">
            <Ionicons name="lock-closed" size={AqaTokens.icon.sm} color={aqaColors.warning} accessible={false} />
            <Text style={styles.lockedText}>{t("messages.locked_banner")}</Text>
          </View>
        ) : null}
        {error ? (
          <View style={styles.errorBanner} accessibilityLiveRegion="polite">
            <Ionicons name="alert-circle-outline" size={AqaTokens.icon.sm} color={aqaColors.dangerText} accessible={false} />
            <Text style={styles.errorText}>{error}</Text>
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
            ListEmptyComponent={<Text style={styles.hint}>{t("messages.empty_thread")}</Text>}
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

        {meta ? (
          <View style={[styles.composer, { paddingBottom: Math.max(insets.bottom, 8) }]}>
            <TextInput
              value={draft}
              onChangeText={(v) => setDraft(v.slice(0, CHAT_MESSAGE_MAX))}
              placeholder={t("messages.placeholder")}
              placeholderTextColor={aqaColors.textLight}
              accessibilityLabel={t("messages.placeholder")}
              multiline
              style={styles.input}
            />
            <Pressable
              onPress={send}
              disabled={!draft.trim()}
              accessibilityRole="button"
              accessibilityLabel={t("messages.send")}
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
  headerBtn: {
    width: AqaTokens.touch.min,
    height: AqaTokens.touch.min,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: aqaColors.borderSubtle,
    backgroundColor: aqaColors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  headerBtnOn: {
    borderColor: "rgba(245, 158, 11, 0.5)",
  },
  lockedBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginHorizontal: AqaTokens.spacing.md,
    marginTop: AqaTokens.spacing.xs,
    paddingHorizontal: AqaTokens.spacing.sm,
    paddingVertical: 8,
    borderRadius: AqaTokens.radii.sm,
    backgroundColor: aqaColors.statusWarningSoft,
  },
  lockedText: {
    flex: 1,
    color: aqaColors.warning,
    fontSize: AqaTokens.fontSize.label,
    lineHeight: 18,
  },
  errorBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginHorizontal: AqaTokens.spacing.md,
    marginTop: AqaTokens.spacing.xs,
    paddingHorizontal: AqaTokens.spacing.sm,
    paddingVertical: 8,
    borderRadius: AqaTokens.radii.sm,
    backgroundColor: aqaColors.statusDangerSoft,
  },
  errorText: {
    flex: 1,
    color: aqaColors.dangerText,
    fontSize: AqaTokens.fontSize.label,
    lineHeight: 18,
  },
  loading: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  list: {
    padding: AqaTokens.spacing.md,
    gap: AqaTokens.spacing.sm,
    flexGrow: 1,
  },
  hint: {
    color: aqaColors.textMuted,
    fontSize: AqaTokens.fontSize.caption,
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
    color: aqaColors.textMuted,
    fontSize: AqaTokens.fontSize.caption,
    fontWeight: "800",
  },
  senderStaff: {
    color: aqaColors.accent,
  },
  bubble: {
    borderRadius: 16,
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
  failedBubble: {
    borderColor: aqaColors.dangerText,
  },
  body: {
    color: aqaColors.textPrimary,
    fontSize: AqaTokens.fontSize.body,
    lineHeight: 21,
  },
  hiddenText: {
    color: aqaColors.textMuted,
    fontStyle: "italic",
  },
  meta: {
    color: aqaColors.textLight,
    fontSize: AqaTokens.fontSize.caption,
    fontVariant: ["tabular-nums"],
  },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: AqaTokens.spacing.xs,
    paddingHorizontal: AqaTokens.spacing.sm,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: aqaColors.borderSubtle,
    backgroundColor: "#060B16",
  },
  input: {
    flex: 1,
    minHeight: AqaTokens.touch.min,
    maxHeight: 140,
    backgroundColor: aqaColors.surfaceSunken,
    color: aqaColors.textPrimary,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: aqaColors.borderSubtle,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: AqaTokens.fontSize.bodyLarge,
  },
  sendButton: {
    width: AqaTokens.touch.min,
    height: AqaTokens.touch.min,
    borderRadius: AqaTokens.touch.min / 2,
    backgroundColor: aqaColors.primary,
    alignItems: "center",
    justifyContent: "center",
  },
});
