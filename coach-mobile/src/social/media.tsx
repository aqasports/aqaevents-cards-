import React, { useEffect, useState } from "react";
import { AccessibilityInfo, ActivityIndicator, AppState, FlatList, Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import { useEvent } from "expo";
import { Image } from "expo-image";
import { useVideoPlayer, VideoView } from "expo-video";
import type { FeedMedia } from "../contract/feed-contract";
import { C, Icon, R, S, Txt } from "./host";
import { useSay } from "./texts";

/** False while the app is in the background: nothing plays then. */
export function useAppActive(): boolean {
  const [active, setActive] = useState(AppState.currentState !== "background");
  useEffect(() => {
    const sub = AppState.addEventListener("change", (next) => setActive(next === "active"));
    return () => sub.remove();
  }, []);
  return active;
}

/** Videos do not start by themselves when the phone asks for less movement. */
export function useAutoplay(): boolean {
  const [allowed, setAllowed] = useState(true);
  useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduced) => mounted && setAllowed(!reduced));
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", (reduced) => setAllowed(!reduced));
    return () => {
      mounted = false;
      sub.remove();
    };
  }, []);
  return allowed;
}

/**
 * A video that plays now. Only one is mounted at a time: each holds a decoder, and cheap phones have
 * few. Everywhere else the first image of the video stands in.
 */
export function PlayingVideo({
  media,
  muted,
  paused = false,
  fit,
  progress = false,
}: {
  media: FeedMedia;
  muted: boolean;
  paused?: boolean;
  fit: "cover" | "contain";
  progress?: boolean;
}) {
  const say = useSay();
  const player = useVideoPlayer({ uri: media.url, useCaching: true }, (p) => {
    p.loop = true;
    p.muted = muted;
    // A silent video in the feed leaves the music of the phone playing.
    p.audioMixingMode = muted ? "mixWithOthers" : "doNotMix";
    p.timeUpdateEventInterval = progress ? 0.25 : 0;
    p.play();
  });
  const [started, setStarted] = useState(false);
  const { status } = useEvent(player, "statusChange", { status: player.status });
  const time = useEvent(player, "timeUpdate", {
    currentTime: 0,
    currentLiveTimestamp: null,
    currentOffsetFromLive: null,
    bufferedPosition: 0,
  });

  useEffect(() => {
    player.muted = muted;
    player.audioMixingMode = muted ? "mixWithOthers" : "doNotMix";
  }, [player, muted]);
  useEffect(() => {
    if (paused) player.pause();
    else player.play();
  }, [player, paused]);

  const seconds = (media.durationMs ?? 0) / 1000 || player.duration;
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <VideoView
        player={player}
        style={[StyleSheet.absoluteFill, { opacity: started ? 1 : 0 }]}
        contentFit={fit}
        nativeControls={false}
        surfaceType="textureView"
        useExoShutter={false}
        onFirstFrameRender={() => setStarted(true)}
      />
      {status === "error" ? (
        <View style={styles.center}>
          <Txt v="strong" style={styles.onPicture}>
            {say("video_error")}
          </Txt>
        </View>
      ) : status === "loading" ? (
        <View style={styles.center}>
          <ActivityIndicator color={C.text} />
        </View>
      ) : null}
      {progress && seconds > 0 ? (
        <View style={styles.track}>
          <View style={[styles.played, { width: `${Math.min(100, (time.currentTime / seconds) * 100)}%` }]} />
        </View>
      ) : null}
    </View>
  );
}

/** "0:42" */
export function clock(ms: number): string {
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export function Picture({ uri, fit }: { uri: string; fit: "cover" | "contain" }) {
  const say = useSay();
  const [failed, setFailed] = useState(false);
  if (failed || !uri) {
    return (
      <View style={styles.center}>
        <Icon name="image-outline" size={32} />
        <Txt v="meta" color={C.textMuted}>
          {say("photo_error")}
        </Txt>
      </View>
    );
  }
  return (
    <Image
      source={uri}
      style={StyleSheet.absoluteFill}
      contentFit={fit}
      transition={150}
      cachePolicy="memory-disk"
      onError={() => setFailed(true)}
      accessible={false}
    />
  );
}

/** Tall phone videos and posters stay whole; only extreme shapes are cut. */
const albumRatio = (media: FeedMedia) => Math.min(1.91, Math.max(0.66, media.width / media.height || 1));

/** The photos, GIFs and videos of a post, one per page. */
export function Album({
  media,
  active,
  onOpen,
}: {
  media: FeedMedia[];
  /** The post is on screen: its video plays, without sound. */
  active: boolean;
  onOpen: (index: number) => void;
}) {
  const say = useSay();
  const autoplay = useAutoplay();
  const { width: screen } = useWindowDimensions();
  const width = Math.min(screen, 640);
  const [index, setIndex] = useState(0);
  const ratio = albumRatio(media[0]);
  const height = Math.round(width / ratio);

  const page = ({ item, index: i }: { item: FeedMedia; index: number }) => {
    const video = item.kind === "video";
    const fit = Math.abs(albumRatio(item) - ratio) < 0.08 ? "cover" : "contain";
    const playing = video && active && autoplay && i === index;
    return (
      <Pressable
        onPress={() => onOpen(i)}
        accessibilityRole="imagebutton"
        accessibilityLabel={say(video ? "video_of" : "photo_of", { n: i + 1, total: media.length })}
        accessibilityHint={say(video ? "open_video" : "open_photo")}
        style={{ width, height }}
      >
        <Picture uri={video ? (item.posterUrl ?? "") : item.url} fit={fit} />
        {playing ? <PlayingVideo media={item} muted fit={fit} /> : null}
        {video ? (
          <View style={[styles.badge, styles.badgeBottom]} pointerEvents="none">
            <Icon name={playing ? "volume-mute" : "play"} size={14} color={C.text} />
            {item.durationMs ? <Txt v="tiny">{clock(item.durationMs)}</Txt> : null}
          </View>
        ) : null}
      </Pressable>
    );
  };

  // Always left to right, so the first photo is the first page in Arabic too.
  // A sideways list grows to fill free height: this height keeps the words and buttons under the photo.
  return (
    <View style={[styles.album, { width, height }]}>
      <FlatList
        data={media}
        keyExtractor={(m) => m.id}
        renderItem={page}
        horizontal
        pagingEnabled
        scrollEnabled={media.length > 1}
        showsHorizontalScrollIndicator={false}
        getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
        onMomentumScrollEnd={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / width))}
        extraData={`${active}:${index}:${autoplay}`}
        windowSize={3}
        initialNumToRender={1}
        style={{ width, height }}
      />
      {media.length > 1 ? (
        <View style={[styles.badge, styles.badgeTop]} pointerEvents="none">
          <Txt v="tiny">{`${index + 1}/${media.length}`}</Txt>
        </View>
      ) : null}
    </View>
  );
}

const FILL = { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 } as const;

const styles = StyleSheet.create({
  center: { ...FILL, alignItems: "center", justifyContent: "center", gap: S.xs },
  onPicture: { padding: S.sm, borderRadius: R.sm, overflow: "hidden", backgroundColor: "rgba(0, 0, 0, 0.72)" },
  track: { position: "absolute", left: 0, right: 0, bottom: 0, height: 3, backgroundColor: "rgba(255, 255, 255, 0.28)", direction: "ltr" },
  played: { height: 3, backgroundColor: C.text },
  album: { direction: "ltr", alignSelf: "center", backgroundColor: C.surface },
  badge: {
    position: "absolute",
    right: S.sm,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    minHeight: 24,
    paddingHorizontal: 8,
    borderRadius: R.pill,
    backgroundColor: "rgba(0, 0, 0, 0.72)",
  },
  badgeTop: { top: S.sm },
  badgeBottom: { bottom: S.sm },
});
