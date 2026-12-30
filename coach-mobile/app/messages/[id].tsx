import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, AppState, FlatList, Pressable, RefreshControl, StyleSheet, TextInput, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { coachApiClient, CoachApiError } from "../../src/api/client";
import {
  AqaIconButton,
  AqaLoading,
  AqaNotice,
  AqaScreen,
  AqaScreenHeader,
  Icon,
  Txt,
} from "../../src/components/AqaUi";
import { CHAT_MESSAGE_MAX, type ChatMessage, type ChatMessagesResponse } from "../../src/contract";
import { formatChatStamp } from "../../src/i18n/format";
import { useCoachStore } from "../../src/state/CoachStore";
import { AqaTokens, aqaColors as C, aqaType } from "../../src/theme/tokens";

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
  const { t, isRtl, chatPushVersion, markChatThreadRead, setChatThreadLockedLocal } = useCoachStore();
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
        style={[styles.message, mine ? styles.mine : styles.theirs]}
      >
        {!mine ? (
          <Txt v="label" color={item.sender.kind !== "member" ? C.primary : C.textMuted}>
            {senderName(item)}
          </Txt>
        ) : null}
        <View
          style={[
            styles.bubble,
            { backgroundColor: mine ? C.surfaceSelected : C.surfaceControl },
            item.hidden && styles.hidden,
            item.local === "failed" && { backgroundColor: C.dangerSoft },
          ]}
        >
          <Txt color={item.hidden ? C.textMuted : C.text} selectable={!item.hidden}>
            {text}
          </Txt>
        </View>
        <Txt v="tiny" color={item.local === "failed" ? C.danger : C.textMuted}>
          {item.local === "sending"
            ? t("messages.sending")
            : item.local === "failed"
            ? t("messages.not_sent_tap")
            : when}
        </Txt>
      </Pressable>
    );
  };

  const isGroup = meta?.kind === "group";

  return (
    <AqaScreen>
      <AqaScreenHeader
        title={meta?.title ?? t("messages.title")}
        subtitle={meta ? (isGroup ? t("messages.kind_group") : t("messages.kind_family")) : undefined}
        rightSlot={
          isGroup ? (
            <AqaIconButton
              icon={meta?.isLocked ? "lock-closed" : "lock-open-outline"}
              color={meta?.isLocked ? C.warning : C.textMuted}
              label={meta?.isLocked ? t("messages.unlock") : t("messages.lock")}
              busy={lockBusy}
              onPress={toggleLock}
            />
          ) : undefined
        }
      />
      {meta?.isLocked ? <AqaNotice icon="lock-closed" tone="warning" text={t("messages.locked_banner")} /> : null}
      {meta?.familyLinked === false ? (
        <AqaNotice icon="information-circle-outline" tone="warning" text={t("messages.no_family")} />
      ) : null}
      {error ? <AqaNotice icon="alert-circle-outline" tone="danger" text={error} /> : null}
      {loading && messages.length === 0 ? (
        <AqaLoading />
      ) : (
        <FlatList
          data={listData}
          inverted
          keyExtractor={(m) => m.id}
          renderItem={renderItem}
          style={styles.flex}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            <Txt color={C.textMuted} style={{ textAlign: "center" }}>
              {t("messages.empty_thread")}
            </Txt>
          }
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                void loadNewer().finally(() => setRefreshing(false));
              }}
              tintColor={C.primary}
              colors={[C.primary]}
              progressBackgroundColor={C.surfaceControl}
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
            placeholderTextColor={C.textMuted}
            selectionColor={C.primary}
            cursorColor={C.primary}
            accessibilityLabel={t("messages.placeholder")}
            multiline
            style={[styles.input, { fontFamily: aqaType("body", isRtl).fontFamily }, isRtl && { textAlign: "right" }]}
          />
          <Pressable
            onPress={send}
            disabled={!draft.trim()}
            accessibilityRole="button"
            accessibilityLabel={t("messages.send")}
            accessibilityState={{ disabled: !draft.trim() }}
            style={({ pressed }) => [styles.send, !draft.trim() && { opacity: 0.4 }, pressed && { opacity: 0.7 }]}
          >
            <View style={isRtl && { transform: [{ scaleX: -1 }] }}>
              <Icon name="send" color={C.onPrimary} />
            </View>
          </Pressable>
        </View>
      ) : null}
    </AqaScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  list: { flexGrow: 1, gap: AqaTokens.spacing.sm, padding: AqaTokens.spacing.md },
  message: { maxWidth: "84%", gap: 2 },
  mine: { alignSelf: "flex-end", alignItems: "flex-end" },
  theirs: { alignSelf: "flex-start", alignItems: "flex-start" },
  bubble: { borderRadius: AqaTokens.radii.md, paddingHorizontal: 12, paddingVertical: 8 },
  hidden: { backgroundColor: "transparent", borderWidth: 1, borderColor: C.border },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: AqaTokens.spacing.xs,
    paddingHorizontal: AqaTokens.spacing.sm,
    paddingTop: AqaTokens.spacing.xs,
    borderTopWidth: 1,
    borderTopColor: C.border,
  },
  input: {
    flex: 1,
    minHeight: AqaTokens.touch.min,
    maxHeight: 132,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: AqaTokens.radii.sm,
    borderWidth: 1,
    borderColor: C.borderStrong,
    backgroundColor: C.surface,
    color: C.text,
    fontSize: 16,
  },
  send: {
    width: AqaTokens.touch.min,
    height: AqaTokens.touch.min,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: AqaTokens.radii.sm,
    backgroundColor: C.primary,
  },
});
