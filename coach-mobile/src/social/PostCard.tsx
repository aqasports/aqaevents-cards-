import React, { memo, useState } from "react";
import { Animated, Pressable, StyleSheet, View } from "react-native";
import { Image } from "expo-image";
import { useRouter } from "expo-router";
import type { FeedPost } from "../contract/feed-contract";
import { ask, toast } from "./dialog";
import { aqaType, C, failureOf, FEED_ROUTE, Icon, IconButton, R, S, StaffMark, Txt, useHost } from "./host";
import { Album } from "./media";
import { removePost, toggleLike } from "./store";
import { ago, isArabic, useSay } from "./texts";

/** The person's photo, or the first letter of the name. AQA itself has its logo. */
export function Avatar({ name, photoUrl, staff = false, size = 40 }: { name: string; photoUrl?: string | null; staff?: boolean; size?: number }) {
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <View
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={[styles.avatar, staff && styles.staff, { width: size, height: size, borderRadius: size / 2 }]}
    >
      {staff ? (
        <StaffMark size={size * 0.66} />
      ) : photoUrl && failed !== photoUrl ? (
        <Image
          source={photoUrl}
          style={{ width: size, height: size }}
          contentFit="cover"
          onError={() => setFailed(photoUrl)}
          accessible={false}
        />
      ) : (
        <Txt v={size >= 72 ? "stat" : "button"} maxFontSizeMultiplier={1.2}>
          {name.trim().charAt(0).toUpperCase()}
        </Txt>
      )}
    </View>
  );
}

/** Text written by people: Arabic takes the Arabic font whatever the language of the app. */
export function WrittenText({ children, large = false, lines }: { children: string; large?: boolean; lines?: number }) {
  return (
    <Txt numberOfLines={lines} selectable={!lines} style={aqaType(large ? "name" : "body", isArabic(children))}>
      {children}
    </Txt>
  );
}

export function postWords(post: FeedPost, locale: string) {
  const arabic = locale === "ar";
  return {
    title: (arabic && post.titleAr) || post.title,
    text: (arabic && post.textAr) || post.text,
  };
}

const LONG_TEXT = 180;

/** One post, edge to edge: who, the pictures, like and comment, the words. */
export const PostCard = memo(function PostCard({
  post,
  active,
  opened = false,
  onRemoved,
}: {
  post: FeedPost;
  active: boolean;
  /** On the post's own page: the whole text, and no link to itself. */
  opened?: boolean;
  onRemoved?: () => void;
}) {
  const router = useRouter();
  const say = useSay();
  const { locale } = useHost();
  const [removing, setRemoving] = useState(false);
  const [heart] = useState(() => new Animated.Value(1));
  const { title, text } = postWords(post, locale);
  const staff = post.author.kind === "staff";
  const cut = !opened && (text.length > LONG_TEXT || text.split("\n").length > 4);

  const like = () => {
    if (!post.liked) {
      Animated.sequence([
        Animated.timing(heart, { toValue: 1.28, duration: 90, useNativeDriver: true }),
        Animated.spring(heart, { toValue: 1, friction: 4, useNativeDriver: true }),
      ]).start();
    }
    toggleLike(post.id).catch((err) => toast(say(`fail_${failureOf(err)}`), "bad"));
  };
  const open = () => router.push(`${FEED_ROUTE}/${post.id}` as never);
  const openMedia = (index: number) => {
    const item = post.media[index];
    router.push(
      (item.kind === "video"
        ? `${FEED_ROUTE}/watch?post=${post.id}&media=${item.id}`
        : `${FEED_ROUTE}/photos?post=${post.id}&index=${index}`) as never
    );
  };
  const remove = async () => {
    if (!(await ask({ title: say("remove_post_title"), body: say("remove_post_body"), confirm: say("remove"), danger: true }))) return;
    setRemoving(true);
    try {
      onRemoved?.();
      await removePost(post.id);
    } catch (err) {
      setRemoving(false);
      toast(say(`fail_${failureOf(err)}`), "bad");
    }
  };

  const likes = say(post.likes === 1 ? "likes_one" : "likes", { n: post.likes });
  const comments = say(post.comments === 1 ? "comments_one" : "comments", { n: post.comments });

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Avatar name={post.author.name} photoUrl={post.author.photoUrl} staff={staff} />
        <View style={styles.flex}>
          <Txt v="strong" numberOfLines={1}>
            {post.author.name}
          </Txt>
          <Txt v="meta" color={C.textMuted} numberOfLines={1}>
            {[staff ? null : say("coach"), ago(say, post.publishedAt)].filter(Boolean).join(" · ")}
          </Txt>
        </View>
        {post.pinned ? (
          <View style={styles.pinned}>
            <Icon name="pin" size={14} color={C.primary} />
            <Txt v="label" color={C.primary}>
              {say("pinned")}
            </Txt>
          </View>
        ) : null}
        {post.mine ? (
          <IconButton icon="trash-outline" label={say("remove")} color={C.textMuted} busy={removing} onPress={() => void remove()} />
        ) : null}
      </View>

      {post.media.length > 0 ? <Album media={post.media} active={active} onOpen={openMedia} /> : null}

      {title || text ? (
        <Pressable
          onPress={opened ? undefined : open}
          disabled={opened}
          accessibilityRole={opened ? "text" : "button"}
          style={styles.words}
        >
          {title ? <Txt style={aqaType("heading", isArabic(title))}>{title}</Txt> : null}
          {text ? (
            <WrittenText large={post.media.length === 0 && !title && text.length < 140} lines={cut ? 4 : undefined}>
              {text}
            </WrittenText>
          ) : null}
          {cut ? (
            <Txt v="label" color={C.primary}>
              {say("more")}
            </Txt>
          ) : null}
        </Pressable>
      ) : null}

      <View style={styles.actions}>
        <Pressable
          onPress={like}
          accessibilityRole="button"
          accessibilityLabel={`${say(post.liked ? "unlike" : "like")}, ${likes}`}
          accessibilityState={{ selected: post.liked }}
          android_ripple={{ color: C.rippleLight, borderless: true }}
          style={styles.action}
        >
          <Animated.View style={{ transform: [{ scale: heart }] }}>
            <Icon name={post.liked ? "heart" : "heart-outline"} size={26} color={post.liked ? C.danger : C.text} />
          </Animated.View>
          {post.likes > 0 ? <Txt v="strong">{String(post.likes)}</Txt> : null}
        </Pressable>
        <Pressable
          onPress={open}
          disabled={opened}
          accessibilityRole="button"
          accessibilityLabel={`${say("comment")}, ${comments}`}
          android_ripple={{ color: C.rippleLight, borderless: true }}
          style={styles.action}
        >
          <Icon name="chatbubble-outline" size={23} color={C.text} />
          {post.comments > 0 ? <Txt v="strong">{String(post.comments)}</Txt> : null}
        </Pressable>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  flex: { flex: 1 },
  avatar: { alignItems: "center", justifyContent: "center", overflow: "hidden", backgroundColor: C.surfaceControl },
  staff: { backgroundColor: C.background, borderWidth: 1, borderColor: C.borderStrong },
  card: { paddingTop: S.sm, borderBottomWidth: 1, borderBottomColor: C.border },
  header: { flexDirection: "row", alignItems: "center", gap: S.sm, minHeight: 48, paddingStart: S.md, paddingEnd: S.xs, marginBottom: S.xs },
  pinned: { flexDirection: "row", alignItems: "center", gap: 4, paddingEnd: S.xs },
  words: { gap: 4, paddingHorizontal: S.md, paddingTop: S.sm },
  actions: { flexDirection: "row", gap: S.xs, paddingHorizontal: S.xs, paddingVertical: 2 },
  action: { flexDirection: "row", alignItems: "center", gap: 6, minWidth: 48, minHeight: 48, paddingHorizontal: S.xs, borderRadius: R.sm },
});
