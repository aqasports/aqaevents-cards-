import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, AppState, BackHandler, FlatList, Linking, Pressable, StyleSheet, View, useWindowDimensions } from "react-native";
import { Image } from "expo-image";
import {
  AssetField,
  getPermissionsAsync,
  MediaType,
  presentPermissionsPicker,
  Query,
  requestPermissionsAsync,
  type AssetMetadata,
  type PermissionResponse,
} from "expo-media-library";
import { AqaBottomBar, AqaButton, AqaChips, AqaEmpty, AqaLoading, AqaScreen, AqaScreenHeader, Icon, Txt } from "../components/AqaUi";
import { FEED_VIDEO_MAX_MS } from "../contract/feed-contract";
import { toast } from "../social";
import { clock } from "../social/media";
import { useCoachStore } from "../state/CoachStore";
import { AqaTokens as T, aqaColors as C } from "../theme/tokens";
import { Camera } from "./Camera";
import type { Pick } from "./upload";

const PAGE = 60;
const COLUMNS = 3;
const GAP = 2;
const ALLOWED = ["photo", "video"] as const;

type Filter = "all" | "photos" | "videos";
const TYPES: Record<Filter, MediaType[]> = {
  all: [MediaType.IMAGE, MediaType.VIDEO],
  photos: [MediaType.IMAGE],
  videos: [MediaType.VIDEO],
};

function toPick(asset: AssetMetadata): Pick {
  const video = asset.mediaType === MediaType.VIDEO;
  return {
    id: asset.id,
    uri: asset.id,
    kind: video ? "video" : /\.gif$/i.test(asset.filename ?? "") ? "gif" : "image",
    width: asset.width || 1,
    height: asset.height || 1,
    durationMs: video ? (asset.duration ?? null) : null,
  };
}

/**
 * The photos and videos of the phone, in the app's own grid. Shown in place of the screen that asks
 * for them, never over it.
 */
export function Gallery({
  max,
  photosOnly = false,
  onDone,
  onClose,
}: {
  max: number;
  /** For the coach's own photo: no video, no GIF. */
  photosOnly?: boolean;
  onDone: (picks: Pick[]) => void;
  onClose: () => void;
}) {
  const { t } = useCoachStore();
  const { width } = useWindowDimensions();
  const [permission, setPermission] = useState<PermissionResponse | null>(null);
  const [filter, setFilter] = useState<Filter>(photosOnly ? "photos" : "all");
  const [items, setItems] = useState<Pick[] | null>(null);
  const [end, setEnd] = useState(false);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [chosen, setChosen] = useState<Pick[]>([]);
  const [camera, setCamera] = useState(false);

  const load = useCallback(
    async (offset: number) => {
      setLoading(true);
      setFailed(false);
      try {
        const found = await new Query()
          .within(AssetField.MEDIA_TYPE, TYPES[filter])
          .orderBy({ key: AssetField.CREATION_TIME, ascending: false })
          .limit(PAGE)
          .offset(offset)
          .exeForMetadata();
        const page = found.map(toPick).filter((p) => !photosOnly || p.kind === "image");
        setItems((prev) => {
          const before = offset ? (prev ?? []) : [];
          return [...before, ...page.filter((p) => !before.some((b) => b.id === p.id))];
        });
        setEnd(found.length < PAGE);
      } catch {
        setFailed(true);
      } finally {
        setLoading(false);
      }
    },
    [filter, photosOnly]
  );
  // Where the next page starts: files left out by the filter count too.
  const [offset, setOffset] = useState(0);

  const askPermission = useCallback(async () => {
    setPermission(await requestPermissionsAsync(false, [...ALLOWED]));
  }, []);
  useEffect(() => {
    void askPermission();
  }, [askPermission]);

  // Back from the phone's settings: the answer may have changed.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void getPermissionsAsync(false, [...ALLOWED]).then(setPermission).catch(() => {});
    });
    return () => sub.remove();
  }, []);

  const granted = permission?.granted === true || permission?.accessPrivileges === "limited";
  useEffect(() => {
    if (!granted) return;
    setItems(null);
    setOffset(0);
    void load(0);
  }, [granted, load]);

  useEffect(() => {
    if (camera) return;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      onClose();
      return true;
    });
    return () => sub.remove();
  }, [camera, onClose]);

  const more = () => {
    if (loading || end || failed || !items) return;
    setOffset(offset + PAGE);
    void load(offset + PAGE);
  };

  const press = (pick: Pick) => {
    const at = chosen.findIndex((c) => c.id === pick.id);
    if (at >= 0) return setChosen(chosen.filter((c) => c.id !== pick.id));
    if (pick.durationMs && pick.durationMs > FEED_VIDEO_MAX_MS + 1_000) return toast(t("media.too_long"), "bad");
    if (max === 1) return onDone([pick]);
    if (chosen.length >= max) return toast(t("media.max", { count: max }), "bad");
    setChosen([...chosen, pick]);
  };

  if (camera) {
    return (
      <Camera
        photosOnly={photosOnly}
        onClose={() => setCamera(false)}
        onDone={(pick) => onDone([...chosen, pick].slice(0, max))}
      />
    );
  }

  const size = Math.floor((width - GAP * (COLUMNS - 1)) / COLUMNS);
  const tile = { width: size, height: size };

  const cell = ({ item }: { item: Pick | "camera" }) => {
    if (item === "camera") {
      return (
        <Pressable
          onPress={() => setCamera(true)}
          accessibilityRole="button"
          accessibilityLabel={t("media.camera")}
          android_ripple={{ color: C.rippleLight }}
          style={[tile, styles.camera]}
        >
          <Icon name="camera" size={30} color={C.primary} />
          <Txt v="label">{t("media.camera")}</Txt>
        </Pressable>
      );
    }
    const at = chosen.findIndex((c) => c.id === item.id);
    const tooLong = Boolean(item.durationMs && item.durationMs > FEED_VIDEO_MAX_MS + 1_000);
    return (
      <Pressable
        onPress={() => press(item)}
        accessibilityRole={max === 1 ? "button" : "checkbox"}
        accessibilityState={{ checked: at >= 0 }}
        accessibilityLabel={
          item.kind === "video" ? t("media.video_label", { time: clock(item.durationMs ?? 0) }) : t("media.photo_label")
        }
        style={tile}
      >
        <Image
          source={item.uri}
          style={[tile, tooLong && { opacity: 0.35 }]}
          contentFit="cover"
          recyclingKey={item.id}
          cachePolicy="memory"
          accessible={false}
        />
        {item.kind !== "image" ? (
          <View style={styles.badge}>
            <Txt v="tiny">{item.kind === "gif" ? "GIF" : clock(item.durationMs ?? 0)}</Txt>
          </View>
        ) : null}
        {max > 1 ? (
          <View style={[styles.mark, at >= 0 && styles.marked]}>
            {at >= 0 ? (
              <Txt v="tiny" color={C.onPrimary}>
                {String(at + 1)}
              </Txt>
            ) : null}
          </View>
        ) : null}
        {at >= 0 ? <View style={styles.chosen} pointerEvents="none" /> : null}
      </Pressable>
    );
  };

  return (
    <AqaScreen>
      <AqaScreenHeader
        title={t(photosOnly ? "media.choose_photo" : "media.choose")}
        subtitle={max > 1 ? t("media.max", { count: max }) : undefined}
        onBack={onClose}
      />
      {!permission ? (
        <AqaLoading />
      ) : !granted ? (
        <View style={styles.flex}>
          <AqaEmpty icon="images-outline" text={t("media.no_access")}>
            <AqaButton
              label={t(permission.canAskAgain ? "media.allow" : "media.open_settings")}
              onPress={() => void (permission.canAskAgain ? askPermission() : Linking.openSettings())}
            />
            <AqaButton kind="secondary" icon="camera-outline" label={t("media.camera")} onPress={() => setCamera(true)} />
          </AqaEmpty>
        </View>
      ) : (
        <>
          {photosOnly ? null : (
            <AqaChips
              label={t("media.filter")}
              value={filter}
              onChange={(key) => setFilter(key as Filter)}
              options={(["all", "photos", "videos"] as const).map((key) => ({ key, label: t(`media.${key}`) }))}
            />
          )}
          {permission.accessPrivileges === "limited" ? (
            <View style={styles.limited}>
              <Txt v="meta" color={C.textMuted} style={styles.flex}>
                {t("media.limited")}
              </Txt>
              <AqaButton
                compact
                kind="secondary"
                label={t("media.limited_more")}
                onPress={() =>
                  void presentPermissionsPicker()
                    .then(() => {
                      setOffset(0);
                      return load(0);
                    })
                    .catch(() => {})
                }
              />
            </View>
          ) : null}
          <FlatList
            data={["camera" as const, ...(items ?? [])]}
            keyExtractor={(item) => (item === "camera" ? "camera" : item.id)}
            renderItem={cell}
            extraData={chosen}
            numColumns={COLUMNS}
            columnWrapperStyle={{ gap: GAP }}
            contentContainerStyle={{ gap: GAP, paddingBottom: T.spacing.lg }}
            style={styles.flex}
            onEndReached={more}
            onEndReachedThreshold={1}
            windowSize={7}
            ListFooterComponent={
              failed ? (
                <View style={styles.foot}>
                  <Txt color={C.textMuted}>{t("media.load_error")}</Txt>
                  <AqaButton compact kind="secondary" label={t("common.retry")} onPress={() => void load(offset)} />
                </View>
              ) : loading ? (
                <ActivityIndicator color={C.primary} style={styles.foot} />
              ) : items?.length === 0 ? (
                <Txt color={C.textMuted} style={styles.foot}>
                  {t("media.empty")}
                </Txt>
              ) : undefined
            }
          />
          {max > 1 ? (
            <AqaBottomBar>
              <AqaButton
                label={chosen.length ? t("media.add_count", { count: chosen.length }) : t("media.add")}
                disabled={chosen.length === 0}
                onPress={() => onDone(chosen)}
                style={styles.flex}
              />
            </AqaBottomBar>
          ) : null}
        </>
      )}
    </AqaScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  camera: { alignItems: "center", justifyContent: "center", gap: 4, backgroundColor: C.surfaceControl },
  badge: { position: "absolute", start: 6, bottom: 6, paddingHorizontal: 6, paddingVertical: 2, borderRadius: T.radii.sm, backgroundColor: "rgba(0, 0, 0, 0.72)" },
  mark: {
    position: "absolute",
    end: 6,
    top: 6,
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 2,
    borderColor: C.text,
    backgroundColor: "rgba(0, 0, 0, 0.4)",
  },
  marked: { borderColor: C.primary, backgroundColor: C.primary },
  chosen: { ...StyleSheet.absoluteFill as object, borderWidth: 3, borderColor: C.primary },
  limited: { flexDirection: "row", alignItems: "center", gap: T.spacing.sm, paddingHorizontal: T.spacing.md, paddingBottom: T.spacing.xs },
  foot: { alignItems: "center", gap: T.spacing.sm, padding: T.spacing.lg, textAlign: "center" },
});
