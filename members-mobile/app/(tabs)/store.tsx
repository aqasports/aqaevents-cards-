import React, { useCallback, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Image, Linking, Pressable, RefreshControl, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect } from "expo-router";
import {
  AqaAmbientBackground,
  AqaEmptyState,
  AqaErrorBanner,
  AqaIslandButton,
  Txt,
} from "../../src/components/AqaUi";
import { MemberApiError, memberApiClient } from "../../src/api/client";
import type { MemberStoreProduct, MemberStoreResponse } from "../../src/contract";
import { formatAmount } from "../../src/i18n/format";
import { useMemberStore } from "../../src/state/MemberStore";
import { AqaTokens, aqaColors } from "../../src/theme/tokens";

const SHOP_URL = "https://aqasports.com/store";
// Coming back to the tab asks again after 2 minutes, like the feed.
const REFRESH_MIN_MS = 120_000;

function ProductCard({ product, onOpen }: { product: MemberStoreProduct; onOpen: () => void }) {
  const { t, locale } = useMemberStore();
  const title = (locale === "ar" ? product.titleAr : locale === "en" ? product.titleEn : null) || product.title;
  const price = product.priceFrom === null ? null : t("store.price_from", { price: formatAmount(product.priceFrom) });
  return (
    <Pressable
      onPress={onOpen}
      accessibilityRole="link"
      accessibilityLabel={[product.isNew ? t("store.new") : "", title, product.brand, price].filter(Boolean).join(", ")}
      accessibilityHint={t("store.open_hint")}
      android_ripple={{ color: aqaColors.rippleLight, foreground: true }}
      style={({ pressed }) => [styles.card, pressed && { opacity: 0.82 }]}
    >
      <View style={styles.photo}>
        {product.photoUrl ? (
          <Image source={{ uri: product.photoUrl }} style={StyleSheet.absoluteFill} resizeMode="contain" accessible={false} />
        ) : (
          <Ionicons name="bag-handle-outline" size={36} color="#5B6472" accessible={false} />
        )}
        {product.isNew ? (
          <Txt v="label" color={aqaColors.onPrimary} style={styles.badge}>
            {t("store.new")}
          </Txt>
        ) : null}
      </View>
      <View style={styles.text}>
        {product.brand ? (
          <Txt v="meta" color={aqaColors.textMuted} numberOfLines={1}>
            {product.brand}
          </Txt>
        ) : null}
        <Txt v="name" numberOfLines={2}>
          {title}
        </Txt>
        {price ? <Txt v="strong">{price}</Txt> : null}
      </View>
    </Pressable>
  );
}

/** The online shop's products. Ordering happens on the shop's website, which stays one tap away whatever loads here. */
export default function StoreScreen() {
  const { t, locale } = useMemberStore();
  const [store, setStore] = useState<MemberStoreResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [linkFailed, setLinkFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const loadedAtRef = useRef(0);
  const inFlightRef = useRef(false);

  const load = useCallback(async (force: boolean) => {
    if (inFlightRef.current || (!force && Date.now() - loadedAtRef.current < REFRESH_MIN_MS)) return;
    inFlightRef.current = true;
    setLoading(true);
    try {
      const fresh = await memberApiClient.getStore();
      // The shop did not answer this time: keep the products already shown.
      setStore((prev) => (fresh.available || !prev?.available ? fresh : prev));
      setError(null);
      if (fresh.available) loadedAtRef.current = Date.now();
    } catch (err) {
      setError(err instanceof MemberApiError ? err.code : "SERVER_ERROR");
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void load(false);
    }, [load])
  );

  // The shop's own search finds a product by its article code.
  const open = (product?: MemberStoreProduct) => {
    setLinkFailed(false);
    const path = product?.code ? `/search?q=${encodeURIComponent(product.code)}` : "";
    Linking.openURL(`${SHOP_URL}/${locale}${path}`).catch(() => setLinkFailed(true));
  };

  return (
    <AqaAmbientBackground>
      <FlatList
        data={store?.products ?? []}
        keyExtractor={(p) => p.id}
        numColumns={2}
        columnWrapperStyle={{ gap: 12 }}
        renderItem={({ item }) => <ProductCard product={item} onOpen={() => open(item)} />}
        contentContainerStyle={styles.content}
        ListHeaderComponent={
          <View style={{ gap: 12 }}>
            <Txt color={aqaColors.textMuted}>{t("store.order_note")}</Txt>
            <AqaIslandButton label={t("store.open")} icon="open-outline" onPress={() => open()} />
            {linkFailed ? <AqaErrorBanner message={t("store.link_failed")} /> : null}
            {error ? <AqaErrorBanner message={t(`errors.${error}`)} /> : null}
          </View>
        }
        ListEmptyComponent={
          loading ? (
            <View style={styles.loading} accessible accessibilityLabel={t("common.loading")}>
              <ActivityIndicator size="large" color={aqaColors.primary} />
            </View>
          ) : store?.available ? (
            <AqaEmptyState icon="bag-handle-outline" title={t("store.empty_title")} body={t("store.empty_body")} />
          ) : store || error ? (
            <View style={{ gap: 12 }}>
              {store ? <Txt color={aqaColors.textMuted}>{t("store.unavailable")}</Txt> : null}
              <AqaIslandButton label={t("common.retry")} icon="refresh" secondary onPress={() => void load(true)} />
            </View>
          ) : undefined
        }
        refreshControl={
          <RefreshControl
            refreshing={loading && Boolean(store?.products.length)}
            onRefresh={() => void load(true)}
            tintColor={aqaColors.accent}
            colors={[aqaColors.primary]}
            progressBackgroundColor={aqaColors.surface}
          />
        }
      />
    </AqaAmbientBackground>
  );
}

const styles = StyleSheet.create({
  content: { padding: AqaTokens.spacing.md, paddingBottom: AqaTokens.spacing.xl, gap: 12 },
  loading: { paddingVertical: AqaTokens.spacing.xl, alignItems: "center" },
  // Half the row even when it is the last one alone.
  card: { flex: 1, maxWidth: "50%", borderRadius: 8, overflow: "hidden", backgroundColor: aqaColors.surface },
  // White: product photos are cut out on white.
  photo: { aspectRatio: 1, alignItems: "center", justifyContent: "center", backgroundColor: "#FFFFFF" },
  badge: {
    position: "absolute",
    top: 8,
    start: 8,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 4,
    overflow: "hidden",
    backgroundColor: aqaColors.primary,
  },
  text: { padding: 12, gap: 2 },
});
