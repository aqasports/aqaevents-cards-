import React, { useCallback, useEffect, useRef, useState } from "react";
import { BackHandler, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { Image } from "expo-image";
import { coachApiClient } from "../../src/api/client";
import { AqaBottomBar, AqaButton, AqaIconButton, AqaNotice, AqaScreen, AqaScreenHeader, Icon, Txt } from "../../src/components/AqaUi";
import { FEED_MEDIA_MAX, FEED_TEXT_MAX, type UploadedMedia } from "../../src/contract/feed-contract";
import { Gallery } from "../../src/media/Gallery";
import { mediaErrorText, uploadMedia, type Pick, type Stop } from "../../src/media/upload";
import { addPost, ask, Avatar, toast } from "../../src/social";
import { clock } from "../../src/social/media";
import { isArabic } from "../../src/social/texts";
import { useCoachStore } from "../../src/state/CoachStore";
import { AqaTokens as T, aqaColors as C, aqaType } from "../../src/theme/tokens";

/** A post for the AQA feed: words, photos, GIFs, videos, or a mix. Everyone sees it at once. */
export default function NewPostScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ pick?: string }>();
  const { user, bootstrap, t, isRtl } = useCoachStore();
  const mediaReady = bootstrap?.mediaReady === true;
  const [text, setText] = useState("");
  const [picks, setPicks] = useState<Pick[]>([]);
  const [picking, setPicking] = useState(params.pick === "1" && mediaReady);
  const [sending, setSending] = useState<{ at: number; share: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Files already sent: pressing Publish again after a cut continues where it stopped.
  const sent = useRef(new Map<string, UploadedMedia>());
  const stop = useRef<Stop>({ stopped: false });

  const empty = !text.trim() && picks.length === 0;

  const leave = useCallback(async () => {
    if (!empty) {
      const yes = await ask({
        title: t("posts.discard_title"),
        body: t(sending ? "posts.discard_sending" : "posts.discard_body"),
        confirm: t("posts.discard"),
        danger: true,
      });
      if (!yes) return;
    }
    stop.current.stopped = true;
    stop.current.now?.();
    router.back();
  }, [empty, sending, router, t]);

  useEffect(() => {
    if (picking) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      void leave();
      return true;
    });
    return () => sub.remove();
  }, [picking, leave]);

  const publish = async () => {
    if (empty || sending) return;
    const run: Stop = { stopped: false };
    stop.current = run;
    setError(null);
    setSending({ at: 0, share: 0 });
    try {
      const media: UploadedMedia[] = [];
      for (const [at, pick] of picks.entries()) {
        let done = sent.current.get(pick.id);
        if (!done) {
          setSending({ at, share: 0 });
          done = await uploadMedia(pick, "post", (share) => setSending({ at, share }), run);
          sent.current.set(pick.id, done);
        }
        media.push(done);
      }
      setSending({ at: picks.length, share: 1 });
      const post = await coachApiClient.publishPost({ text: text.trim(), media });
      addPost(post);
      if (run.stopped) return;
      toast(t("posts.published"));
      router.back();
    } catch (err) {
      if (run.stopped) return;
      setError(mediaErrorText(err, t));
      setSending(null);
    }
  };

  if (picking) {
    return (
      <Gallery
        max={FEED_MEDIA_MAX - picks.length}
        onClose={() => setPicking(false)}
        onDone={(added) => {
          setPicks([...picks, ...added.filter((a) => !picks.some((p) => p.id === a.id))]);
          setPicking(false);
        }}
      />
    );
  }

  const busy = sending !== null;
  const progress = sending
    ? sending.at < picks.length
      ? t("posts.sending_file", { n: sending.at + 1, total: picks.length, percent: Math.round(sending.share * 100) })
      : t("posts.sending")
    : null;

  return (
    <AqaScreen>
      <Stack.Screen options={{ gestureEnabled: false }} />
      <AqaScreenHeader title={t("posts.new")} onBack={() => void leave()} />
      <ScrollView style={styles.flex} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.author}>
          <Avatar name={user?.name ?? ""} photoUrl={user?.photoUrl} />
          <View style={styles.flex}>
            <Txt v="strong">{user?.name}</Txt>
            <Txt v="meta" color={C.textMuted}>
              {t("posts.audience")}
            </Txt>
          </View>
        </View>
        <TextInput
          value={text}
          onChangeText={setText}
          maxLength={FEED_TEXT_MAX}
          multiline
          autoFocus={params.pick !== "1"}
          editable={!busy}
          placeholder={t("feed.prompt")}
          placeholderTextColor={C.textMuted}
          selectionColor={C.primary}
          cursorColor={C.primary}
          accessibilityLabel={t("posts.field_body")}
          style={[
            styles.input,
            { fontFamily: aqaType("body", text ? isArabic(text) : isRtl).fontFamily },
            isRtl && { textAlign: "right" },
          ]}
        />
        {picks.length > 0 ? (
          <View style={styles.grid}>
            {picks.map((pick, i) => (
              <View key={pick.id} style={styles.tile}>
                <Image source={pick.uri} style={StyleSheet.absoluteFill} contentFit="cover" accessible={false} />
                {pick.kind !== "image" ? (
                  <View style={styles.badge}>
                    <Icon name={pick.kind === "gif" ? "images" : "videocam"} size={14} color={C.text} />
                    <Txt v="tiny">{pick.kind === "gif" ? "GIF" : pick.durationMs ? clock(pick.durationMs) : t("media.video")}</Txt>
                  </View>
                ) : null}
                {busy ? (
                  sent.current.has(pick.id) || sending.at > i ? (
                    <View style={styles.cover}>
                      <Icon name="checkmark-circle" size={32} color={C.success} />
                    </View>
                  ) : (
                    <View style={styles.cover}>
                      <Txt v="strong">{sending.at === i ? `${Math.round(sending.share * 100)}%` : ""}</Txt>
                    </View>
                  )
                ) : (
                  <View style={styles.remove}>
                    <AqaIconButton
                      icon="close"
                      label={t("posts.remove_file", { n: i + 1 })}
                      onPress={() => {
                        sent.current.delete(pick.id);
                        setPicks(picks.filter((p) => p.id !== pick.id));
                      }}
                    />
                  </View>
                )}
              </View>
            ))}
          </View>
        ) : null}
        {mediaReady ? (
          <AqaButton
            kind="secondary"
            icon="images-outline"
            label={t("feed.add_media")}
            disabled={busy || picks.length >= FEED_MEDIA_MAX}
            onPress={() => setPicking(true)}
          />
        ) : (
          <Txt v="meta" color={C.textMuted}>
            {t("media.not_ready")}
          </Txt>
        )}
      </ScrollView>
      {error ? <AqaNotice icon="alert-circle" tone="danger" text={error} /> : null}
      {progress ? (
        <Txt v="meta" color={C.textMuted} style={styles.progress} accessibilityLiveRegion="polite">
          {progress}
        </Txt>
      ) : null}
      <AqaBottomBar>
        <AqaButton
          label={t(error ? "common.retry" : "posts.publish")}
          loading={busy}
          disabled={empty || busy}
          onPress={() => void publish()}
          style={styles.flex}
        />
      </AqaBottomBar>
    </AqaScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { gap: T.spacing.md, padding: T.spacing.md, paddingBottom: T.spacing.lg },
  author: { flexDirection: "row", alignItems: "center", gap: T.spacing.sm },
  input: { minHeight: 110, padding: 0, color: C.text, fontSize: 18, lineHeight: 27, textAlignVertical: "top" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: T.spacing.xs },
  tile: { width: "31.5%", aspectRatio: 1, borderRadius: T.radii.sm, overflow: "hidden", backgroundColor: C.surfaceControl },
  badge: {
    position: "absolute",
    start: 6,
    bottom: 6,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: T.radii.sm,
    backgroundColor: "rgba(0, 0, 0, 0.72)",
  },
  cover: { position: "absolute", top: 0, right: 0, bottom: 0, left: 0, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(0, 0, 0, 0.6)" },
  remove: { position: "absolute", top: 0, end: 0, borderBottomStartRadius: T.radii.sm, backgroundColor: "rgba(0, 0, 0, 0.72)" },
  progress: { paddingHorizontal: T.spacing.md, paddingBottom: T.spacing.xs, textAlign: "center" },
});
