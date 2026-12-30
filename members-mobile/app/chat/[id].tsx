import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  AppState,
  FlatList,
  KeyboardAvoidingView,
  Pressable,
  RefreshControl,
  StyleSheet,
  TextInput,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AqaAmbientBackground, AqaErrorBanner, AqaScreenHeader, Txt } from "../../src/components/AqaUi";
import { MemberApiError, memberApiClient, newMutationId } from "../../src/api/client";
import { CHAT_MESSAGE_MAX, type ChatMessage, type ChatMessagesResponse } from "../../src/contract";
import { formatChatStamp } from "../../src/i18n/format";
import { ask, Avatar, toast } from "../../src/social";
import { useMemberStore } from "../../src/state/MemberStore";
import { AqaTokens, aqaColors, aqaType } from "../../src/theme/tokens";

// Returning to the app fetches new messages at most once every 2 minutes (no timer, no polling).
const FOREGROUND_REFRESH_MIN_MS = 120_000;

type LocalMessage = ChatMessage & {
  /** Set while a message typed here is not confirmed by the server. */
  local?: "sending" | "failed";
  clientMutationId?: string;
};

/** One conversation. New messages arrive on push, pull-to-refresh, or when the app comes back. */
export default function ChatThreadScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const threadId = String(id ?? "");
  const { t, isRtl, chatPushVersion, markChatThreadRead, pushState } = useMemberStore();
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

  const report = async (message: LocalMessage) => {
    if (message.local || message.sender.isMe || message.hidden) return;
    const yes = await ask({
      title: t("chat.report_title"),
      body: t("chat.report_body"),
      confirm: t("chat.report_confirm"),
      danger: true,
    });
    if (!yes) return;
    try {
      await memberApiClient.reportChatMessage(message.id);
      toast(t("chat.report_done"));
    } catch (err) {
      setError(errorText(err));
    }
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
    const when = formatChatStamp(item.createdAt);
    const text = item.hidden ? t("chat.hidden") : item.body ?? "";
    const bubble = (
      <Pressable
        onLongPress={() => void report(item)}
        onPress={item.local === "failed" && item.clientMutationId ? () => void deliver(item.id, item.body ?? "", item.clientMutationId!) : undefined}
        accessibilityRole={item.local === "failed" ? "button" : "text"}
        accessibilityLabel={`${mine ? t("chat.you") : senderName(item)}, ${when}, ${text}${
          item.local === "failed" ? `, ${t("chat.not_sent")}` : ""
        }`}
        accessibilityHint={!mine && !item.hidden ? t("chat.report_hint") : undefined}
        style={[styles.message, mine ? styles.mine : styles.theirs]}
      >
        {!mine ? (
          <Txt v="label" color={item.sender.kind === "member" ? aqaColors.textMuted : aqaColors.primary}>
            {senderName(item)}
          </Txt>
        ) : null}
        <View
          style={[
            styles.bubble,
            { backgroundColor: mine ? aqaColors.surfaceSelected : aqaColors.surfaceControl },
            item.hidden && styles.hidden,
            item.local === "failed" && { backgroundColor: aqaColors.statusDangerSoft },
          ]}
        >
          <Txt color={item.hidden ? aqaColors.textMuted : aqaColors.text} selectable={!item.hidden}>
            {text}
          </Txt>
        </View>
        <Txt v="tiny" color={item.local === "failed" ? aqaColors.dangerText : aqaColors.textMuted}>
          {item.local === "sending"
            ? t("chat.sending")
            : item.local === "failed"
            ? t("chat.not_sent")
            : when}
        </Txt>
      </Pressable>
    );
    if (mine || item.sender.kind !== "coach") return bubble;
    return (
      <View style={styles.withPhoto}>
        <Avatar name={item.sender.name} photoUrl={item.sender.photoUrl} size={32} />
        {bubble}
      </View>
    );
  };

  const canWrite = meta?.canWrite ?? false;

  return (
    <AqaAmbientBackground>
      <AqaScreenHeader title={meta?.title ?? t("chat.title")} subtitle={meta?.kind === "group" ? t("chat.group_thread") : undefined} />
      {/* "padding" on Android too, as in the coach app: the window no longer shrinks for the keyboard. */}
      <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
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
            keyboardShouldPersistTaps="handled"
            ListFooterComponent={
              pushState !== "on" ? (
                <Txt v="meta" color={aqaColors.textMuted} style={styles.center}>
                  {t("chat.no_push_hint")}
                </Txt>
              ) : undefined
            }
            ListEmptyComponent={
              <Txt color={aqaColors.textMuted} style={styles.center}>
                {t("chat.empty_thread")}
              </Txt>
            }
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => {
                  setRefreshing(true);
                  void loadNewer().finally(() => setRefreshing(false));
                }}
                tintColor={aqaColors.accent}
                colors={[aqaColors.primary]}
                progressBackgroundColor={aqaColors.surface}
              />
            }
          />
        )}

        {meta && !canWrite ? (
          <View
            style={[styles.bottomBar, { alignItems: "center", paddingTop: 12, paddingBottom: Math.max(insets.bottom, 12) }]}
          >
            <Ionicons name="lock-closed" size={AqaTokens.icon.sm} color={aqaColors.textMuted} accessible={false} />
            <Txt v="meta" color={aqaColors.textMuted} style={{ flex: 1 }}>
              {t("chat.locked")}
            </Txt>
          </View>
        ) : meta ? (
          <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, 8) }]}>
            <TextInput
              value={draft}
              onChangeText={(v) => setDraft(v.slice(0, CHAT_MESSAGE_MAX))}
              placeholder={t("chat.placeholder")}
              placeholderTextColor={aqaColors.textMuted}
              selectionColor={aqaColors.accent}
              cursorColor={aqaColors.accent}
              accessibilityLabel={t("chat.placeholder")}
              multiline
              style={[styles.input, { fontFamily: aqaType("body", isRtl).fontFamily }, isRtl && { textAlign: "right" }]}
            />
            <Pressable
              onPress={send}
              disabled={!draft.trim()}
              accessibilityRole="button"
              accessibilityLabel={t("chat.send")}
              accessibilityState={{ disabled: !draft.trim() }}
              style={({ pressed }) => [styles.send, !draft.trim() && { opacity: 0.4 }, pressed && { opacity: 0.8 }]}
            >
              <View style={isRtl && { transform: [{ scaleX: -1 }] }}>
                <Ionicons name="send" size={AqaTokens.icon.md} color={aqaColors.onPrimary} />
              </View>
            </Pressable>
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </AqaAmbientBackground>
  );
}

const styles = StyleSheet.create({
  banner: { paddingHorizontal: AqaTokens.spacing.md },
  loading: { flex: 1, alignItems: "center", justifyContent: "center" },
  list: { flexGrow: 1, gap: AqaTokens.spacing.sm, padding: AqaTokens.spacing.md },
  center: { textAlign: "center" },
  message: { maxWidth: "84%", gap: 2 },
  mine: { alignSelf: "flex-end", alignItems: "flex-end" },
  theirs: { alignSelf: "flex-start", alignItems: "flex-start" },
  withPhoto: { flexDirection: "row", alignItems: "flex-start", gap: 8, paddingEnd: 32 },
  bubble: { borderRadius: AqaTokens.radii.md, paddingHorizontal: 12, paddingVertical: 8 },
  hidden: { backgroundColor: "transparent", borderWidth: 1, borderColor: aqaColors.border },
  bottomBar: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: AqaTokens.spacing.xs,
    paddingHorizontal: AqaTokens.spacing.sm,
    paddingTop: AqaTokens.spacing.xs,
    borderTopWidth: 1,
    borderTopColor: aqaColors.border,
  },
  input: {
    flex: 1,
    minHeight: AqaTokens.touch.min,
    maxHeight: 132,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: AqaTokens.radii.sm,
    borderWidth: 1,
    borderColor: aqaColors.borderStrong,
    backgroundColor: aqaColors.surface,
    color: aqaColors.text,
    fontSize: 16,
  },
  send: {
    width: AqaTokens.touch.min,
    height: AqaTokens.touch.min,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: AqaTokens.radii.sm,
    backgroundColor: aqaColors.primary,
  },
});
