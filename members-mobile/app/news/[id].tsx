import React, { useEffect } from "react";
import { ActivityIndicator, Image, ScrollView, StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import {
  AqaAmbientBackground,
  AqaDoubleBezelCard,
  AqaEmptyState,
  AqaScreenHeader,
} from "../../src/components/AqaUi";
import { formatDate } from "../../src/i18n/format";
import { newsText } from "../../src/i18n/news";
import { useMemberStore } from "../../src/state/MemberStore";
import { AqaTokens, aqaColors, aqaFonts } from "../../src/theme/tokens";

/** One AQA post in full. Uses the feed already loaded; fetches it when opened from a notification. */
export default function NewsPostScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, locale, news, isLoadingNews, loadNews } = useMemberStore();
  const post = news?.find((p) => p.id === id) ?? null;

  useEffect(() => {
    if (!post) void loadNews(true);
    // Only when this post is missing from the feed in memory.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, Boolean(post)]);

  const text = post ? newsText(post, locale) : null;

  return (
    <AqaAmbientBackground>
      <AqaScreenHeader title={t("news.title")} />
      <ScrollView contentContainerStyle={styles.content}>
        {!post || !text ? (
          isLoadingNews || !news ? (
            <View style={styles.loading} accessible accessibilityLabel={t("common.loading")}>
              <ActivityIndicator size="large" color={aqaColors.primary} />
            </View>
          ) : (
            <AqaDoubleBezelCard>
              <AqaEmptyState icon="newspaper-outline" title={t("news.title")} body={t("news.not_found")} />
            </AqaDoubleBezelCard>
          )
        ) : (
          <AqaDoubleBezelCard padding={0}>
            {post.imageUrl ? (
              <Image source={{ uri: post.imageUrl }} style={styles.image} resizeMode="cover" accessible={false} />
            ) : null}
            <View style={styles.body}>
              <Text style={styles.title} accessibilityRole="header">
                {text.title}
              </Text>
              {post.authorName ? (
                <Text style={styles.date}>{t("news.by_coach", { name: post.authorName })}</Text>
              ) : null}
              <Text style={styles.date}>{t("news.published_on", { date: formatDate(post.publishedAt) })}</Text>
              <Text style={styles.text} selectable>
                {text.body}
              </Text>
            </View>
          </AqaDoubleBezelCard>
        )}
      </ScrollView>
    </AqaAmbientBackground>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: AqaTokens.spacing.md,
    paddingBottom: AqaTokens.spacing.xl,
  },
  loading: {
    paddingVertical: AqaTokens.spacing.xl,
    alignItems: "center",
  },
  image: {
    width: "100%",
    height: 220,
    backgroundColor: aqaColors.surfaceSunken,
  },
  body: {
    padding: AqaTokens.spacing.md,
    gap: AqaTokens.spacing.xs,
  },
  title: {
    color: aqaColors.textPrimary,
    fontSize: AqaTokens.fontSize.headline,
    fontFamily: aqaFonts.bodyBold,
  },
  date: {
    color: aqaColors.textMuted,
    fontSize: AqaTokens.fontSize.label,
    fontFamily: aqaFonts.body,
  },
  text: {
    color: aqaColors.textPrimary,
    fontSize: AqaTokens.fontSize.bodyLarge,
    fontFamily: aqaFonts.body,
    lineHeight: 25,
    marginTop: AqaTokens.spacing.xs,
  },
});
