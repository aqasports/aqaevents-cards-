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
  AqaSectionHeader,
} from "../../src/components/AqaUi";
import { formatDate } from "../../src/i18n/format";
import { newsText } from "../../src/i18n/news";
import { useMemberStore } from "../../src/state/MemberStore";
import { AqaTokens, aqaColors } from "../../src/theme/tokens";

/** AQA news for this family: pinned first, then newest. Loads when the tab is shown. */
export default function NewsScreen() {
  const { t, locale, news, isLoadingNews, newsError, loadNews, markNewsSeen } = useMemberStore();
  const router = useRouter();

  // Shown: fetch if older than 2 minutes, and mark what is there as seen (clears the tab dot).
  useFocusEffect(
    useCallback(() => {
      void loadNews(false);
      markNewsSeen();
    }, [loadNews, markNewsSeen])
  );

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
          />
        }
      >
        <AqaSectionHeader title={t("news.title")} />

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
          news.map((post) => {
            const text = newsText(post, locale);
            const date = t("news.published_on", { date: formatDate(post.publishedAt) });
            return (
              <AqaDoubleBezelCard
                key={post.id}
                style={styles.card}
                padding={0}
                onPress={() => router.push(`/news/${post.id}`)}
                accessibilityLabel={`${post.pinned ? `${t("news.pinned")}, ` : ""}${text.title}, ${date}`}
                accessibilityHint={t("news.open_hint")}
              >
                {post.imageUrl ? (
                  <Image source={{ uri: post.imageUrl }} style={styles.image} resizeMode="cover" accessible={false} />
                ) : null}
                <View style={styles.cardBody}>
                  {post.pinned ? (
                    <View style={styles.pinnedRow}>
                      <Ionicons name="pin" size={AqaTokens.icon.sm} color={aqaColors.warning} accessible={false} />
                      <Text style={styles.pinnedText}>{t("news.pinned")}</Text>
                    </View>
                  ) : null}
                  <Text style={styles.title}>{text.title}</Text>
                  <Text style={styles.date}>{date}</Text>
                  <Text style={styles.excerpt} numberOfLines={3}>
                    {text.body}
                  </Text>
                </View>
              </AqaDoubleBezelCard>
            );
          })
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
  card: {
    marginTop: AqaTokens.spacing.md,
  },
  loading: {
    paddingVertical: AqaTokens.spacing.xl,
    alignItems: "center",
  },
  spacedTop: {
    marginTop: AqaTokens.spacing.sm,
  },
  image: {
    width: "100%",
    height: 160,
    backgroundColor: aqaColors.surfaceSunken,
  },
  cardBody: {
    padding: AqaTokens.spacing.md,
    gap: 4,
  },
  pinnedRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  pinnedText: {
    color: aqaColors.warning,
    fontSize: AqaTokens.fontSize.caption,
    fontWeight: "800",
  },
  title: {
    color: aqaColors.textPrimary,
    fontSize: AqaTokens.fontSize.title,
    fontWeight: "800",
  },
  date: {
    color: aqaColors.textMuted,
    fontSize: AqaTokens.fontSize.caption,
  },
  excerpt: {
    color: aqaColors.textPrimary,
    fontSize: AqaTokens.fontSize.body,
    lineHeight: 22,
    marginTop: 2,
  },
});
