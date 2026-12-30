import React, { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Animated, PanResponder, StyleSheet, View, useWindowDimensions, type GestureResponderEvent } from "react-native";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { AqaBottomBar, AqaButton, AqaIconButton, AqaScreen, AqaScreenHeader, Txt } from "../components/AqaUi";
import { useCoachStore } from "../state/CoachStore";
import { AqaTokens as T, aqaColors as C } from "../theme/tokens";
import { clampView, cropRect, type CropView } from "./crop-rect";
import type { Pick } from "./upload";

const START: CropView = { zoom: 1, x: 0, y: 0 };
const SIZE = 512;
interface Working {
  uri: string;
  width: number;
  height: number;
}

/** Moves and zooms the photo under a round window, then cuts a 512-pixel square. */
export function PhotoCrop({
  pick,
  busy,
  onDone,
  onClose,
}: {
  pick: Pick;
  busy: boolean;
  onDone: (photo: Pick) => void;
  onClose: () => void;
}) {
  const { t } = useCoachStore();
  const { width: screen, height: screenHeight } = useWindowDimensions();
  const box = Math.min(screen - T.spacing.md * 2, 420, screenHeight * 0.5);
  const [photo, setPhoto] = useState<Working | null>(null);
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState(START);
  const [cutting, setCutting] = useState(false);

  // A smaller copy, already turned the right way: its real size is what the cut is measured on.
  useEffect(() => {
    let mounted = true;
    void (async () => {
      try {
        const image = await ImageManipulator.manipulate(pick.uri).resize({ width: 1440 }).renderAsync();
        const saved = await image.saveAsync({ compress: 0.92, format: SaveFormat.JPEG });
        if (mounted) setPhoto({ uri: saved.uri, width: saved.width, height: saved.height });
      } catch {
        if (mounted) setFailed(true);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [pick.uri]);

  const viewRef = useRef(view);
  viewRef.current = view;
  const photoRef = useRef(photo);
  photoRef.current = photo;
  const boxRef = useRef(box);
  boxRef.current = box;

  const pan = useMemo(() => {
    let from = START;
    let fingers = 0;
    let gap = 0;
    let startX = 0;
    let startY = 0;
    const read = (e: GestureResponderEvent) => {
      const [a, b] = e.nativeEvent.touches;
      if (!a) return null;
      if (!b) return { n: 1, x: a.pageX, y: a.pageY, gap: 0 };
      return { n: 2, x: (a.pageX + b.pageX) / 2, y: (a.pageY + b.pageY) / 2, gap: Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY) };
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        fingers = 0;
      },
      onPanResponderMove: (e) => {
        const now = read(e);
        const image = photoRef.current;
        if (!now || !image) return;
        // A finger was added or lifted: start again from here, so the photo does not jump.
        if (now.n !== fingers) {
          fingers = now.n;
          from = viewRef.current;
          gap = now.gap;
          startX = now.x;
          startY = now.y;
          return;
        }
        const zoom = now.n === 2 && gap > 0 ? (from.zoom * now.gap) / gap : from.zoom;
        const grown = zoom / from.zoom;
        setView(
          clampView(
            { zoom, x: from.x * grown + now.x - startX, y: from.y * grown + now.y - startY },
            image.width,
            image.height,
            boxRef.current
          )
        );
      },
    });
  }, []);

  const step = (by: number) => {
    if (!photo) return;
    setView((v) => clampView({ zoom: v.zoom * by, x: v.x * by, y: v.y * by }, photo.width, photo.height, box));
  };

  const done = async () => {
    if (!photo) return;
    setCutting(true);
    try {
      const image = await ImageManipulator.manipulate(photo.uri)
        .crop(cropRect(view, photo.width, photo.height, box))
        .resize({ width: SIZE, height: SIZE })
        .renderAsync();
      const saved = await image.saveAsync({ compress: 0.86, format: SaveFormat.JPEG });
      onDone({ id: saved.uri, uri: saved.uri, kind: "image", width: SIZE, height: SIZE, durationMs: null });
    } catch {
      setFailed(true);
    } finally {
      setCutting(false);
    }
  };

  const base = photo ? box / Math.min(photo.width, photo.height) : 1;
  return (
    <AqaScreen>
      <AqaScreenHeader title={t("photo.crop_title")} onBack={onClose} />
      <View style={styles.area}>
        <View style={[styles.box, { width: box, height: box }]} {...pan.panHandlers} accessible accessibilityLabel={t("photo.crop_hint")}>
          {photo ? (
            <Animated.Image
              source={{ uri: photo.uri }}
              accessible={false}
              style={{
                width: photo.width * base,
                height: photo.height * base,
                transform: [{ translateX: view.x }, { translateY: view.y }, { scale: view.zoom }],
              }}
            />
          ) : failed ? (
            <Txt color={C.textMuted} style={styles.center}>
              {t("media.unreadable")}
            </Txt>
          ) : (
            <ActivityIndicator color={C.primary} />
          )}
          {/* A thick round border hides what falls outside the circle. */}
          <View
            pointerEvents="none"
            style={[styles.ring, { width: box * 2, height: box * 2, borderRadius: box, borderWidth: box / 2, left: -box / 2, top: -box / 2 }]}
          />
        </View>
        <View style={styles.zoom}>
          <AqaIconButton icon="remove-circle-outline" label={t("photo.zoom_out")} onPress={() => step(1 / 1.25)} />
          <Txt v="meta" color={C.textMuted} style={styles.center}>
            {t("photo.crop_hint")}
          </Txt>
          <AqaIconButton icon="add-circle-outline" label={t("photo.zoom_in")} onPress={() => step(1.25)} />
        </View>
      </View>
      <AqaBottomBar>
        <AqaButton
          label={t("photo.use")}
          loading={busy || cutting}
          disabled={!photo || busy || cutting}
          onPress={() => void done()}
          style={styles.flex}
        />
      </AqaBottomBar>
    </AqaScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { flexShrink: 1, textAlign: "center" },
  area: { flex: 1, alignItems: "center", justifyContent: "center", gap: T.spacing.lg, padding: T.spacing.md },
  // Always left to right: moving the photo right must move it right.
  box: { direction: "ltr", overflow: "hidden", alignItems: "center", justifyContent: "center", backgroundColor: C.surface },
  ring: { position: "absolute", borderColor: "rgba(0, 0, 0, 0.66)" },
  zoom: { flexDirection: "row", alignItems: "center", gap: T.spacing.sm },
});
