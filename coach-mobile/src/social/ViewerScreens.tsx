import React, { useEffect, useMemo, useRef, useState } from "react";
import { FlatList, Pressable, StyleSheet, View, useWindowDimensions, type ListViewToken as ViewToken } from "react-native";
import { useIsFocused, useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { FeedMedia, FeedPost } from "../contract/feed-contract";
import { toast } from "./dialog";
import { C, failureOf, FEED_ROUTE, Icon, IconButton, R, S, Txt, useHost } from "./host";
import { Picture, PlayingVideo, useAppActive } from "./media";
import { Avatar, postWords, WrittenText } from "./PostCard";
import { loadMore, toggleLike, useFeed } from "./store";
import { useSay } from "./texts";

interface Clip {
  post: FeedPost;
  media: FeedMedia;
}

/** Every video of the feed, one per screen, with sound: swipe up for the next one. */
export function WatchScreen() {
  const params = useLocalSearchParams<{ post: string; media: string }>();
  const router = useRouter();
  const say = useSay();
  const { locale, isRtl } = useHost();
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const appActive = useAppActive();
  const { posts, lists } = useFeed();
  const [height, setHeight] = useState(0);
  const [activeId, setActiveId] = useState(params.media);
  const [muted, setMuted] = useState(false);
  const [pausedId, setPausedId] = useState<string | null>(null);

  const clips = useMemo<Clip[]>(() => {
    const ids = lists.all.ids?.includes(params.post) ? lists.all.ids : [params.post];
    return ids.flatMap((id) => {
      const post = posts[id];
      return post ? post.media.filter((m) => m.kind === "video").map((media) => ({ post, media })) : [];
    });
  }, [lists.all.ids, posts, params.post]);
  // Where the reader came in; later pages must not move it.
  const [start] = useState(() => Math.max(0, clips.findIndex((c) => c.media.id === params.media)));

  const onViewable = useRef(({ viewableItems }: { viewableItems: ViewToken[] }) => {
    const next = (viewableItems[0]?.item as Clip | undefined)?.media.id;
    if (next) {
      setActiveId(next);
      setPausedId(null);
    }
  }).current;

  // Opened again after the phone cleared its memory: nothing to show, back to the feed.
  const empty = clips.length === 0;
  useEffect(() => {
    if (empty) router.back();
  }, [empty, router]);

  const like = (post: FeedPost) => toggleLike(post.id).catch((err) => toast(say(`fail_${failureOf(err)}`), "bad"));

  const page = ({ item: { post, media } }: { item: Clip }) => {
    const active = media.id === activeId && focused && appActive;
    const paused = pausedId === media.id;
    const { title, text } = postWords(post, locale);
    const words = title || text;
    return (
      <View style={{ height }}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => setPausedId(paused ? null : media.id)}
          accessibilityRole="button"
          accessibilityLabel={say(paused ? "play" : "pause")}
        >
          <Picture uri={media.posterUrl ?? ""} fit="contain" />
          {active ? <PlayingVideo media={media} muted={muted} paused={paused} fit="contain" progress /> : null}
          {paused ? (
            <View style={styles.center} pointerEvents="none">
              <View style={styles.playMark}>
                <Icon name="play" size={34} color={C.text} />
              </View>
            </View>
          ) : null}
        </Pressable>

        <View style={[styles.foot, { paddingBottom: insets.bottom + S.md }]} pointerEvents="box-none">
          <View style={styles.words} pointerEvents="none">
            <View style={styles.author}>
              <Avatar name={post.author.name} photoUrl={post.author.photoUrl} staff={post.author.kind === "staff"} size={36} />
              <Txt v="strong" numberOfLines={1} style={styles.flex}>
                {post.author.name}
              </Txt>
            </View>
            {words ? <WrittenText lines={2}>{words}</WrittenText> : null}
          </View>
          <View style={styles.side}>
            <Pressable
              onPress={() => void like(post)}
              accessibilityRole="button"
              accessibilityLabel={`${say(post.liked ? "unlike" : "like")}, ${say(post.likes === 1 ? "likes_one" : "likes", { n: post.likes })}`}
              accessibilityState={{ selected: post.liked }}
              style={styles.sideButton}
            >
              <Icon name={post.liked ? "heart" : "heart-outline"} size={30} color={post.liked ? C.danger : C.text} />
              <Txt v="label">{String(post.likes)}</Txt>
            </Pressable>
            <Pressable
              onPress={() => router.push(`${FEED_ROUTE}/${post.id}` as never)}
              accessibilityRole="button"
              accessibilityLabel={`${say("comment")}, ${say(post.comments === 1 ? "comments_one" : "comments", { n: post.comments })}`}
              style={styles.sideButton}
            >
              <Icon name="chatbubble-outline" size={27} color={C.text} />
              <Txt v="label">{String(post.comments)}</Txt>
            </Pressable>
          </View>
        </View>
      </View>
    );
  };

  return (
    <View style={styles.screen} onLayout={(e) => setHeight(Math.round(e.nativeEvent.layout.height))}>
      {height > 0 && !empty ? (
        <FlatList
          data={clips}
          keyExtractor={(c) => c.media.id}
          renderItem={page}
          extraData={`${activeId}:${pausedId}:${muted}:${focused}:${appActive}`}
          pagingEnabled
          showsVerticalScrollIndicator={false}
          initialScrollIndex={start}
          getItemLayout={(_, index) => ({ length: height, offset: height * index, index })}
          viewabilityConfig={MOSTLY}
          onViewableItemsChanged={onViewable}
          onEndReached={() => void loadMore("all")}
          onEndReachedThreshold={2}
          initialNumToRender={1}
          windowSize={3}
        />
      ) : null}
      <View style={[styles.bar, { top: insets.top + 4 }]} pointerEvents="box-none">
        <View style={styles.round}>
          <IconButton icon={isRtl ? "arrow-forward" : "arrow-back"} label={say("close")} onPress={() => router.back()} />
        </View>
        <View style={styles.round}>
          <IconButton icon={muted ? "volume-mute" : "volume-high"} label={say(muted ? "unmute" : "mute")} onPress={() => setMuted(!muted)} />
        </View>
      </View>
    </View>
  );
}

/** The photos of one post, whole, one per screen. A video in the album opens the player. */
export function PhotosScreen() {
  const params = useLocalSearchParams<{ post: string; index: string }>();
  const router = useRouter();
  const say = useSay();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [height, setHeight] = useState(0);
  const post = useFeed().posts[params.post];
  const photos = (post?.media ?? []).filter((m) => m.kind !== "video");
  const opened = post?.media[Number(params.index)]?.id;
  const [start] = useState(() => Math.max(0, photos.findIndex((m) => m.id === opened)));
  const [index, setIndex] = useState(start);
  const missing = photos.length === 0;
  useEffect(() => {
    if (missing) router.back();
  }, [missing, router]);

  return (
    <View style={[styles.screen, { direction: "ltr" }]} onLayout={(e) => setHeight(Math.round(e.nativeEvent.layout.height))}>
      {missing || !height ? null : (
        <FlatList
          data={photos}
          keyExtractor={(m) => m.id}
          renderItem={({ item, index: i }) => (
            <View
              style={{ width, height }}
              accessible
              accessibilityRole="image"
              accessibilityLabel={say("photo_of", { n: i + 1, total: photos.length })}
            >
              <Picture uri={item.url} fit="contain" />
            </View>
          )}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          initialScrollIndex={start}
          getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          onMomentumScrollEnd={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / width))}
          windowSize={3}
        />
      )}
      <View style={[styles.bar, { top: insets.top + 4 }]} pointerEvents="box-none">
        <View style={styles.round}>
          <IconButton icon="close" label={say("close")} onPress={() => router.back()} />
        </View>
        {photos.length > 1 ? (
          <View style={styles.counter}>
            <Txt v="label">{`${index + 1}/${photos.length}`}</Txt>
          </View>
        ) : null}
      </View>
    </View>
  );
}

const MOSTLY = { itemVisiblePercentThreshold: 60 };
const SCRIM = "rgba(0, 0, 0, 0.6)";

const FILL = { position: "absolute", top: 0, right: 0, bottom: 0, left: 0 } as const;

const styles = StyleSheet.create({
  flex: { flex: 1 },
  screen: { flex: 1, backgroundColor: "#000000" },
  center: { ...FILL, alignItems: "center", justifyContent: "center" },
  playMark: { width: 72, height: 72, borderRadius: 36, paddingLeft: 5, alignItems: "center", justifyContent: "center", backgroundColor: SCRIM },
  bar: { position: "absolute", left: S.sm, right: S.sm, flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  round: { borderRadius: 24, backgroundColor: SCRIM },
  counter: { paddingHorizontal: S.sm, paddingVertical: 6, borderRadius: R.pill, backgroundColor: SCRIM },
  foot: { position: "absolute", left: 0, right: 0, bottom: 0, flexDirection: "row", alignItems: "flex-end", gap: S.sm, paddingHorizontal: S.sm },
  words: { flex: 1, gap: 6, padding: S.sm, borderRadius: R.md, backgroundColor: SCRIM },
  author: { flexDirection: "row", alignItems: "center", gap: S.xs },
  side: { gap: S.xs, borderRadius: R.md, backgroundColor: SCRIM },
  sideButton: { minWidth: 56, minHeight: 60, alignItems: "center", justifyContent: "center", gap: 2 },
});
