import React, { useCallback } from "react";
import { ActivityIndicator, Image, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import {
  AqaAmbientBackground,
  AqaDoubleBezelCard,
  AqaEmptyState,
  AqaErrorBanner,
  AqaIslandButton,
  AqaScreenTitle,
} from "../../src/components/AqaUi";
import type { MemberNewsPost } from "../../src/contract";
import { formatDate } from "../../src/i18n/format";
import { newsText } from "../../src/i18n/news";
import { useMemberStore } from "../../src/state/MemberStore";
import { AqaTokens, aqaColors, aqaFonts } from "../../src/theme/tokens";

/** AQA news for this family: pinned first, then newest. Loads when the tab is shown. */
export default function NewsScreen() {
  const { t, locale, isRtl, news, isLoadingNews, newsError, loadNews, markNewsSeen } = useMemberStore();
  const router = useRouter();

  // Shown: fetch if older than 2 minutes, and mark what is there as seen (clears the tab dot).
  useFocusEffect(
    useCallback(() => {
      void loadNews(false);
      markNewsSeen();
    }, [loadNews, markNewsSeen])
  );

  const renderPost = (post: MemberNewsPost) => {
    const text = newsText(post, locale);
    const date = [
      post.authorName ? t("news.by_coach", { name: post.authorName }) : null,
      t("news.published_on", { date: formatDate(post.publishedAt) }),
    ]
      .filter(Boolean)
      .join(" · ");
    const a11y = {
      onPress: () => router.push(`/news/${post.id}`),
      accessibilityLabel: `${post.pinned ? `${t("news.pinned")}, ` : ""}${text.title}, ${date}`,
      accessibilityHint: t("news.open_hint"),
    };

    // Pinned posts are featured: full-width image, cyan top bar, longer excerpt.
    if (post.pinned) {
      return (
        <AqaDoubleBezelCard key={post.id} style={styles.card} padding={0} glowEffect {...a11y}>
          {post.imageUrl ? (
            <Image source={{ uri: post.imageUrl }} style={styles.featureImage} resizeMode="cover" accessible={false} />
          ) : null}
          <View style={styles.featureBody}>
            <View style={styles.pinnedChip}>
              <Ionicons name="pin" size={12} color={aqaColors.onPrimary} accessible={false} />
              <Text style={styles.pinnedText}>{t("news.pinned")}</Text>
            </View>
            <Text style={styles.featureTitle}>{text.title}</Text>
            <Text style={styles.date}>{date}</Text>
            <Text style={styles.excerpt} numberOfLines={3}>
              {text.body}
            </Text>
          </View>
        </AqaDoubleBezelCard>
      );
    }

    return (
      <AqaDoubleBezelCard key={post.id} style={styles.card} padding={0} {...a11y}>
        <View style={styles.row}>
          {post.imageUrl ? (
            <Image source={{ uri: post.imageUrl }} style={styles.thumb} resizeMode="cover" accessible={false} />
          ) : (
            <View style={[styles.thumb, styles.thumbEmpty]}>
              <Ionicons name="newspaper-outline" size={AqaTokens.icon.lg} color={aqaColors.textLight} />
            </View>
          )}
          <View style={{ flex: 1 }}>
            <Text style={styles.rowTitle} numberOfLines={2}>
              {text.title}
            </Text>
            <Text style={styles.date}>{date}</Text>
            <Text style={styles.rowExcerpt} numberOfLines={1}>
              {text.body}
            </Text>
          </View>
          <Ionicons name={isRtl ? "chevron-back" : "chevron-forward"} size={AqaTokens.icon.md} color={aqaColors.textLight} />
        </View>
      </AqaDoubleBezelCard>
    );
  };

  return (
    <AqaAmbientBackground>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={isLoadingNews && Boolean(news)}
            onRefresh={() => void loadNews(true)}
            tintColor={aqaColors.accent}
            colors={[aqaColors.primary]}
            progressBackgroundColor={aqaColors.surface}
          />
        }
      >
        <AqaScreenTitle title={t("news.title")} />

        {news && newsError ? (
          <AqaErrorBanner message={newsError === "NETWORK_ERROR" ? t("news.offline") : t(`errors.${newsError}`)} />
        ) : null}

        {!news ? (
          newsError ? (
            <AqaDoubleBezelCard style={styles.card}>
              <AqaErrorBanner message={t(`errors.${newsError}`)} />
              <AqaIslandButton
                label={t("common.retry")}
                icon="refresh"
                secondary
                onPress={() => void loadNews(true)}
                style={styles.spacedTop}
              />
            </AqaDoubleBezelCard>
          ) : (
            <View style={styles.loading} accessible accessibilityLabel={t("common.loading")}>
              <ActivityIndicator size="large" color={aqaColors.primary} />
            </View>
          )
        ) : news.length === 0 ? (
          <AqaDoubleBezelCard style={styles.card}>
            <AqaEmptyState icon="newspaper-outline" title={t("news.empty_title")} body={t("news.empty_body")} />
          </AqaDoubleBezelCard>
        ) : (
          news.map(renderPost)
        )}
      </ScrollView>
    </AqaAmbientBackground>
  );
}

const F = aqaFonts;

const styles = StyleSheet.create({
  content: {
    padding: AqaTokens.spacing.md,
    paddingBottom: AqaTokens.spacing.xl,
  },
  card: {
    marginTop: AqaTokens.spacing.sm,
  },
  loading: {
    paddingVertical: AqaTokens.spacing.xl,
    alignItems: "center",
  },
  spacedTop: {
    marginTop: AqaTokens.spacing.sm,
  },
  featureImage: {
    width: "100%",
    aspectRatio: 16 / 9,
    backgroundColor: aqaColors.surfaceSunken,
  },
  featureBody: {
    padding: AqaTokens.spacing.md,
    gap: 6,
  },
  pinnedChip: {
    alignSelf: "flex-start",
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: aqaColors.accent,
    borderRadius: AqaTokens.radii.xs,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  pinnedText: {
    color: aqaColors.onPrimary,
    fontFamily: F.display,
    fontSize: AqaTokens.fontSize.caption,
    letterSpacing: AqaTokens.letterSpacing.label,
    textTransform: "uppercase",
  },
  featureTitle: {
    color: aqaColors.textPrimary,
    fontFamily: F.displayHeavy,
    fontSize: AqaTokens.fontSize.display - 2,
    lineHeight: AqaTokens.fontSize.display + 2,
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  date: {
    color: aqaColors.textMuted,
    fontFamily: F.displaySemi,
    fontSize: AqaTokens.fontSize.label,
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
  excerpt: {
    color: aqaColors.textPrimary,
    fontFamily: F.body,
    fontSize: AqaTokens.fontSize.body,
    lineHeight: 22,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: AqaTokens.spacing.sm,
    padding: AqaTokens.spacing.sm,
    minHeight: 88,
  },
  thumb: {
    width: 64,
    height: 64,
    borderRadius: AqaTokens.radii.sm,
    backgroundColor: aqaColors.surfaceSunken,
  },
  thumbEmpty: {
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: aqaColors.borderSubtle,
  },
  rowTitle: {
    color: aqaColors.textPrimary,
    fontFamily: F.display,
    fontSize: AqaTokens.fontSize.title,
    letterSpacing: 0.4,
    textTransform: "uppercase",
  },
  rowExcerpt: {
    color: aqaColors.textMuted,
    fontFamily: F.body,
    fontSize: AqaTokens.fontSize.label,
    marginTop: 2,
  },
});
