import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Pressable, StyleSheet, TextInput, View } from "react-native";
import { useIsFocused, useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { COMMENT_MAX, type FeedComment } from "../contract/feed-contract";
import { ask, toast } from "./dialog";
import { aqaType, Button, C, failureOf, Icon, IconButton, newId, R, S, ScreenHeader, Txt, useHost } from "./host";
import { useAppActive } from "./media";
import { Avatar, PostCard, WrittenText } from "./PostCard";
import { getComments, loadPost, removeComment, reportComment, sendComment, useFeed, type Failure } from "./store";
import { ago, useSay } from "./texts";

function CommentRow({ comment, onAct, busy }: { comment: FeedComment; onAct: () => void; busy: boolean }) {
  const say = useSay();
  const { author } = comment;
  const coach = author.kind === "coach";
  const name = author.isParent ? say("parent", { name: author.name }) : author.name;
  return (
    <View style={styles.comment}>
      <Avatar name={author.name} photoUrl={author.photoUrl} size={36} />
      <View style={styles.flex}>
        <Txt v="meta" color={C.textMuted}>
          <Txt v="strong" color={coach ? C.primary : C.text}>
            {name}
          </Txt>
          {`  ${[coach ? say("coach") : null, ago(say, comment.createdAt)].filter(Boolean).join(" · ")}`}
        </Txt>
        <WrittenText>{comment.body}</WrittenText>
      </View>
      <IconButton
        icon={comment.mine ? "trash-outline" : "flag-outline"}
        label={`${say(comment.mine ? "remove" : "report")}: ${name}`}
        color={C.textMuted}
        busy={busy}
        onPress={onAct}
      />
    </View>
  );
}

/** One post with its comments. Opened from the feed, or from a notification. */
export function PostScreen() {
  const { id: rawId } = useLocalSearchParams<{ id: string }>();
  const id = String(rawId ?? "");
  const router = useRouter();
  const say = useSay();
  const { isRtl } = useHost();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const appActive = useAppActive();
  const post = useFeed().posts[id];

  const [postFailure, setPostFailure] = useState<Failure | null>(null);
  const [comments, setComments] = useState<FeedComment[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  // Same id when the same words are sent again after a lost answer: stored once.
  const pending = useRef<{ text: string; id: string } | null>(null);

  const load = useCallback(
    async (from: string | null) => {
      setLoading(true);
      setFailure(null);
      try {
        const page = await getComments(id, from);
        setComments((prev) => {
          const before = from ? (prev ?? []) : [];
          return [...before, ...page.comments.filter((c) => !before.some((b) => b.id === c.id))];
        });
        setCursor(page.nextCursor);
      } catch (err) {
        setFailure(failureOf(err));
      } finally {
        setLoading(false);
      }
    },
    [id]
  );

  const loadThisPost = useCallback(async () => {
    setPostFailure(null);
    try {
      await loadPost(id);
    } catch (err) {
      setPostFailure(failureOf(err));
    }
  }, [id]);

  useEffect(() => {
    setComments(null);
    void loadThisPost();
    void load(null);
  }, [loadThisPost, load]);

  const send = async () => {
    const text = draft.trim();
    if (!text || sending) return;
    if (pending.current?.text !== text) pending.current = { text, id: newId("com") };
    setSending(true);
    try {
      const comment = await sendComment(id, pending.current.id, text);
      pending.current = null;
      setComments((prev) => [comment, ...(prev ?? []).filter((c) => c.id !== comment.id)]);
      setDraft("");
    } catch (err) {
      toast(say(`fail_${failureOf(err)}`), "bad");
    } finally {
      setSending(false);
    }
  };

  const act = async (comment: FeedComment) => {
    const yes = comment.mine
      ? await ask({ title: say("remove_comment_title"), body: comment.body, confirm: say("remove"), danger: true })
      : await ask({ title: say("report_title"), body: say("report_body"), confirm: say("report"), danger: true });
    if (!yes) return;
    setBusyId(comment.id);
    try {
      if (comment.mine) {
        await removeComment(id, comment.id);
        setComments((prev) => prev?.filter((c) => c.id !== comment.id) ?? prev);
      } else {
        await reportComment(comment.id);
        toast(say("reported"));
      }
    } catch (err) {
      toast(say(`fail_${failureOf(err)}`), "bad");
    } finally {
      setBusyId(null);
    }
  };

  const problem = (text: string, onRetry?: () => void) => (
    <View style={styles.message}>
      <Txt color={C.textMuted} style={styles.center}>
        {text}
      </Txt>
      {onRetry ? <Button kind="secondary" icon="refresh" label={say("retry")} onPress={onRetry} /> : null}
    </View>
  );
  const spinner = (
    <View style={styles.message} accessible accessibilityLabel={say("loading")}>
      <ActivityIndicator color={C.primary} />
    </View>
  );

  return (
    <KeyboardAvoidingView behavior="padding" style={styles.screen}>
      <ScreenHeader title={say("post")} />
      {!post ? (
        postFailure === "gone" ? (
          problem(say("post_gone"))
        ) : postFailure ? (
          problem(say(`fail_${postFailure}`), () => {
            void loadThisPost();
            void load(null);
          })
        ) : (
          spinner
        )
      ) : (
        <>
          <FlatList
            data={comments ?? []}
            keyExtractor={(c) => c.id}
            renderItem={({ item }) => <CommentRow comment={item} busy={busyId === item.id} onAct={() => void act(item)} />}
            extraData={busyId}
            style={styles.flex}
            contentContainerStyle={styles.list}
            keyboardShouldPersistTaps="handled"
            ListHeaderComponent={
              <>
                <PostCard post={post} opened active={focused && appActive} onRemoved={() => router.back()} />
                <Txt v="heading" accessibilityRole="header" style={styles.title}>
                  {say("comments_title")}
                </Txt>
              </>
            }
            ListEmptyComponent={
              failure ? (
                problem(`${say("comments_error")} ${say(`fail_${failure}`)}`, () => void load(null))
              ) : comments ? (
                <Txt color={C.textMuted} style={styles.none}>
                  {say("comments_empty")}
                </Txt>
              ) : (
                spinner
              )
            }
            ListFooterComponent={
              comments && comments.length > 0 && (cursor || failure) ? (
                <Button
                  kind="secondary"
                  label={say(failure ? "retry" : "comments_older")}
                  loading={loading}
                  onPress={() => void load(cursor)}
                  style={styles.older}
                />
              ) : undefined
            }
          />
          <View style={[styles.composer, { paddingBottom: Math.max(insets.bottom, S.xs) }]}>
            <TextInput
              value={draft}
              onChangeText={setDraft}
              maxLength={COMMENT_MAX}
              multiline
              editable={!sending}
              placeholder={say("comment_placeholder")}
              placeholderTextColor={C.textMuted}
              selectionColor={C.primary}
              cursorColor={C.primary}
              accessibilityLabel={say("comment_placeholder")}
              style={[styles.input, { fontFamily: aqaType("body", isRtl).fontFamily }, isRtl && { textAlign: "right" }]}
            />
            <Pressable
              onPress={() => void send()}
              disabled={!draft.trim() || sending}
              accessibilityRole="button"
              accessibilityLabel={say("comment_send")}
              accessibilityState={{ disabled: !draft.trim() || sending, busy: sending }}
              style={({ pressed }) => [styles.send, (!draft.trim() || pressed) && { opacity: 0.45 }]}
            >
              {sending ? (
                <ActivityIndicator size="small" color={C.onPrimary} />
              ) : (
                <View style={isRtl && { transform: [{ scaleX: -1 }] }}>
                  <Icon name="send" color={C.onPrimary} />
                </View>
              )}
            </Pressable>
          </View>
        </>
      )}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  screen: { flex: 1, backgroundColor: C.background },
  center: { textAlign: "center" },
  list: { paddingBottom: S.md },
  title: { paddingHorizontal: S.md, paddingTop: S.md, paddingBottom: S.xs },
  none: { paddingHorizontal: S.md, paddingBottom: S.lg },
  comment: { flexDirection: "row", alignItems: "flex-start", gap: S.sm, paddingStart: S.md, paddingEnd: S.xs, paddingVertical: S.xs },
  message: { alignItems: "center", gap: S.sm, padding: S.lg },
  older: { marginHorizontal: S.md, marginTop: S.xs },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: S.xs,
    paddingHorizontal: S.sm,
    paddingTop: S.xs,
    borderTopWidth: 1,
    borderTopColor: C.border,
  },
  input: {
    flex: 1,
    minHeight: 48,
    maxHeight: 120,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: R.sm,
    borderWidth: 1,
    borderColor: C.borderStrong,
    backgroundColor: C.surface,
    color: C.text,
    fontSize: 16,
  },
  send: { width: 48, height: 48, alignItems: "center", justifyContent: "center", borderRadius: R.sm, backgroundColor: C.primary },
});
