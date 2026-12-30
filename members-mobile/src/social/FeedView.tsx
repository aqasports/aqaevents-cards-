import React, { useCallback, useRef, useState } from "react";
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, View, type ListViewToken as ViewToken } from "react-native";
import { useFocusEffect } from "expo-router";
import type { FeedPost } from "../contract/feed-contract";
import { toast } from "./dialog";
import { Button, C, Icon, S, Txt } from "./host";
import { useAppActive } from "./media";
import { PostCard } from "./PostCard";
import { loadFeed, loadMore, retryMore, useFeed, type FeedList } from "./store";
import { useSay } from "./texts";

/** The AQA feed, newest first after the pinned posts. The video most in view plays without sound. */
export function FeedView({
  list = "all",
  header,
  emptyText,
  onShown,
}: {
  list?: FeedList;
  header?: React.ReactElement;
  emptyText?: string;
  /** Called each time the reader arrives on the screen. */
  onShown?: () => void;
}) {
  const say = useSay();
  const appActive = useAppActive();
  const { posts, lists } = useFeed();
  const { ids, loading, failure, cursor, at } = lists[list];
  const [activeId, setActiveId] = useState<string | null>(null);
  const [focused, setFocused] = useState(true);
  const [pulling, setPulling] = useState(false);

  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      void loadFeed(list);
      onShown?.();
      return () => setFocused(false);
    }, [list, onShown])
  );

  // FlatList refuses a new callback between renders.
  const onViewable = useRef(({ viewableItems }: { viewableItems: ViewToken[] }) => {
    setActiveId((viewableItems[0]?.item as FeedPost | undefined)?.id ?? null);
  }).current;

  const data = (ids ?? []).map((id) => posts[id]).filter((p): p is FeedPost => Boolean(p));

  const retry = (text: string, onPress: () => void) => (
    <View style={styles.message}>
      <Icon name="cloud-offline-outline" size={36} color={C.borderStrong} />
      <Txt color={C.textMuted} style={styles.center}>
        {text}
      </Txt>
      <Button kind="secondary" icon="refresh" label={say("retry")} onPress={onPress} />
    </View>
  );

  return (
    <FlatList
      data={data}
      keyExtractor={(post) => post.id}
      renderItem={({ item }) => <PostCard post={item} active={focused && appActive && item.id === activeId} />}
      extraData={`${activeId}:${focused}:${appActive}`}
      ListHeaderComponent={
        <>
          {header}
          {failure && data.length > 0 && at === 0 ? (
            <Txt v="meta" color={C.warning} style={[styles.center, styles.saved]}>
              {say("feed_saved")}
            </Txt>
          ) : null}
        </>
      }
      viewabilityConfig={VIEWABLE}
      onViewableItemsChanged={onViewable}
      onEndReached={() => void loadMore(list)}
      onEndReachedThreshold={1.5}
      windowSize={7}
      initialNumToRender={3}
      style={styles.flex}
      contentContainerStyle={styles.content}
      ListEmptyComponent={
        ids ? (
          <View style={styles.message}>
            <Icon name="images-outline" size={40} color={C.borderStrong} />
            <Txt color={C.textMuted} style={styles.center}>
              {emptyText ?? say("feed_empty")}
            </Txt>
          </View>
        ) : failure && !loading ? (
          retry(`${say("feed_error")} ${say(`fail_${failure}`)}`, () => void loadFeed(list, true))
        ) : (
          <View style={styles.message} accessible accessibilityLabel={say("loading")}>
            <ActivityIndicator size="large" color={C.primary} />
          </View>
        )
      }
      ListFooterComponent={
        data.length === 0 ? undefined : failure ? (
          retry(say(`fail_${failure}`), () => void retryMore(list))
        ) : cursor ? (
          <View style={styles.message}>
            <ActivityIndicator color={C.primary} />
          </View>
        ) : (
          <Txt v="meta" color={C.textMuted} style={[styles.center, styles.end]}>
            {say("feed_end")}
          </Txt>
        )
      }
      refreshControl={
        <RefreshControl
          refreshing={pulling}
          onRefresh={() => {
            setPulling(true);
            void loadFeed(list, true).then((failed) => {
              setPulling(false);
              if (failed) toast(say(`fail_${failed}`), "bad");
            });
          }}
          tintColor={C.primary}
          colors={[C.primary]}
          progressBackgroundColor={C.surfaceControl}
        />
      }
    />
  );
}

const VIEWABLE = { itemVisiblePercentThreshold: 55, minimumViewTime: 150 };

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { flexGrow: 1 },
  center: { textAlign: "center" },
  end: { padding: S.lg },
  saved: { paddingHorizontal: S.md, paddingVertical: S.xs },
  message: { alignItems: "center", gap: S.sm, padding: S.xl },
});
