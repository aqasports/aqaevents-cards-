import React, { useCallback, useState } from "react";
import { Alert, FlatList, RefreshControl, StyleSheet, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { coachApiClient } from "../../src/api/client";
import {
  AqaBottomBar,
  AqaButton,
  AqaEmpty,
  AqaLoadError,
  AqaLoading,
  AqaRow,
  AqaScreen,
  AqaScreenHeader,
  Txt,
} from "../../src/components/AqaUi";
import type { CoachPost } from "../../src/contract";
import { formatCategory, formatChatStamp } from "../../src/i18n/format";
import { useCoachStore } from "../../src/state/CoachStore";
import { aqaColors as C } from "../../src/theme/tokens";

/** The coach's own posts now shown in the members app. Fetched when the screen is shown. */
export default function PostsScreen() {
  const router = useRouter();
  const { t, locale } = useCoachStore();
  const [posts, setPosts] = useState<CoachPost[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      setPosts(await coachApiClient.getPosts());
    } catch {
      setFailed(true);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load])
  );

  const audience = (post: CoachPost) =>
    post.audience === "all"
      ? t("posts.everyone")
      : post.audience === "category"
        ? formatCategory(post.audienceName ?? "", locale)
        : (post.audienceName ?? "");

  const confirmRemove = (post: CoachPost) =>
    Alert.alert(t("posts.remove_title"), `${post.title}\n\n${t("posts.remove_body")}`, [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t("posts.remove"),
        style: "destructive",
        onPress: async () => {
          setRemovingId(post.id);
          try {
            await coachApiClient.removePost(post.id);
            setPosts((prev) => prev?.filter((p) => p.id !== post.id) ?? prev);
          } catch {
            Alert.alert(t("common.error"), t("messages.offline"));
          } finally {
            setRemovingId(null);
          }
        },
      },
    ]);

  return (
    <AqaScreen>
      <AqaScreenHeader title={t("posts.title")} subtitle={t("posts.sub")} />
      {failed && !refreshing ? (
        <AqaLoadError text={t("posts.load_error")} onRetry={() => void load()} />
      ) : !posts ? (
        <AqaLoading />
      ) : (
        <FlatList
          style={styles.flex}
          data={posts}
          keyExtractor={(post) => post.id}
          renderItem={({ item }) => (
            <AqaRow style={styles.post}>
              <Txt v="name">{item.title}</Txt>
              <Txt v="meta" color={C.textMuted}>
                {audience(item)} · {formatChatStamp(item.publishedAt)}
              </Txt>
              <Txt>{item.body}</Txt>
              <View style={styles.actions}>
                <AqaButton
                  compact
                  kind="danger"
                  label={t("posts.remove")}
                  accessibilityLabel={`${t("posts.remove")}: ${item.title}`}
                  loading={removingId === item.id}
                  disabled={removingId !== null && removingId !== item.id}
                  onPress={() => confirmRemove(item)}
                />
              </View>
            </AqaRow>
          )}
          ListEmptyComponent={<AqaEmpty icon="newspaper-outline" text={t("posts.empty")} />}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                void load().finally(() => setRefreshing(false));
              }}
              tintColor={C.primary}
              colors={[C.primary]}
              progressBackgroundColor={C.surfaceControl}
            />
          }
        />
      )}
      <AqaBottomBar>
        <AqaButton label={t("posts.new")} icon="create-outline" onPress={() => router.push("/posts/new")} style={styles.flex} />
      </AqaBottomBar>
    </AqaScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  post: { flexDirection: "column", alignItems: "stretch", gap: 4 },
  actions: { flexDirection: "row", marginTop: 4 },
});
