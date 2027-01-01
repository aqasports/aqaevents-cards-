import React, { useEffect, useRef, useState } from "react";
import { BackHandler, Linking, Platform, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { CameraView, useCameraPermissions, useMicrophonePermissions } from "expo-camera";
import { AqaButton, AqaEmpty, AqaIconButton, AqaLoading, AqaScreen, AqaScreenHeader, Txt } from "../components/AqaUi";
import { FEED_VIDEO_MAX_MS } from "../contract/feed-contract";
import { toast } from "../social";
import { clock, useAppActive } from "../social/media";
import { useCoachStore } from "../state/CoachStore";
import { AqaTokens as T, aqaColors as C } from "../theme/tokens";
import type { Pick } from "./upload";

/** The app's own camera: one photo, or a video of 60 seconds at most. */
export function Camera({ photosOnly, onDone, onClose }: { photosOnly: boolean; onDone: (pick: Pick) => void; onClose: () => void }) {
  const { t } = useCoachStore();
  const insets = useSafeAreaInsets();
  const active = useAppActive();
  const camera = useRef<React.ComponentRef<typeof CameraView>>(null);
  const [permission, ask] = useCameraPermissions();
  const [microphone, askMicrophone] = useMicrophonePermissions();
  const [video, setVideo] = useState(false);
  const [front, setFront] = useState(photosOnly);
  const [flash, setFlash] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [recordedMs, setRecordedMs] = useState<number | null>(null);
  const recording = recordedMs !== null;
  // Left while filming: the unfinished video is thrown away.
  const closed = useRef(false);

  useEffect(() => {
    if (permission && !permission.granted && permission.canAskAgain) void ask();
    // Asked once, on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [permission === null]);

  const close = () => {
    closed.current = true;
    if (recording) camera.current?.stopRecording();
    onClose();
  };
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      closeRef.current();
      return true;
    });
    return () => sub.remove();
  }, []);

  const chooseVideo = async () => {
    setVideo(true);
    // Refused: the video is filmed without sound.
    if (!microphone?.granted && microphone?.canAskAgain !== false) await askMicrophone();
  };

  const takePhoto = async () => {
    setBusy(true);
    try {
      const photo = await camera.current?.takePictureAsync({ quality: 0.9, exif: false });
      if (!photo) throw new Error("no photo");
      onDone({ id: photo.uri, uri: photo.uri, kind: "image", width: photo.width, height: photo.height, durationMs: null });
    } catch {
      setBusy(false);
      toast(t("media.camera_error"), "bad");
    }
  };

  const film = async () => {
    if (recording) {
      camera.current?.stopRecording();
      return;
    }
    setRecordedMs(0);
    try {
      const file = await camera.current?.recordAsync({ maxDuration: FEED_VIDEO_MAX_MS / 1000 });
      if (closed.current) return;
      if (!file) throw new Error("no video");
      onDone({ id: file.uri, uri: file.uri, kind: "video", width: 9, height: 16, durationMs: null });
    } catch {
      if (!closed.current) toast(t("media.camera_error"), "bad");
    } finally {
      if (!closed.current) setRecordedMs(null);
    }
  };

  if (!permission) return <AqaLoading />;
  if (!permission.granted) {
    return (
      <AqaScreen>
        <AqaScreenHeader title={t("media.camera")} onBack={onClose} />
        <AqaEmpty icon="camera-outline" text={t("media.no_camera")}>
          <AqaButton
            label={t(permission.canAskAgain ? "media.allow_camera" : "media.open_settings")}
            onPress={() => void (permission.canAskAgain ? ask() : Linking.openSettings())}
          />
        </AqaEmpty>
      </AqaScreen>
    );
  }

  return (
    <View style={styles.screen}>
      <CameraView
        ref={camera}
        style={styles.flex}
        active={active}
        mode={video ? "video" : "picture"}
        facing={front ? "front" : "back"}
        flash={flash && !video ? "on" : "off"}
        enableTorch={flash && video}
        mute={!microphone?.granted}
        videoQuality="720p"
        onCameraReady={() => setReady(true)}
        onMountError={() => toast(t("media.camera_error"), "bad")}
        onRecordingProgress={({ duration }) => setRecordedMs((prev) => (prev === null ? prev : duration * 1000))}
      />
      <View style={[styles.top, { top: insets.top + 4 }]}>
        <View style={styles.round}>
          <AqaIconButton icon="close" label={t("common.back")} onPress={close} />
        </View>
        {recording ? (
          <View style={styles.time} accessibilityLiveRegion="none">
            <View style={styles.dot} />
            <Txt v="strong">{`${clock(recordedMs)} / ${clock(FEED_VIDEO_MAX_MS)}`}</Txt>
          </View>
        ) : null}
        <View style={styles.round}>
          <AqaIconButton
            icon={flash ? "flash" : "flash-off"}
            label={t(flash ? "media.flash_off" : "media.flash_on")}
            onPress={() => setFlash(!flash)}
          />
        </View>
      </View>

      <View style={[styles.bottom, { paddingBottom: insets.bottom + T.spacing.md }]}>
        {/* The Windows camera takes photos only: a video is chosen from the folders. */}
        {photosOnly || recording || Platform.OS === "web" ? null : (
          <View style={styles.modes} accessibilityRole="tablist">
            {([false, true] as const).map((isVideo) => (
              <Pressable
                key={String(isVideo)}
                onPress={() => {
                  setReady(false);
                  if (isVideo) void chooseVideo();
                  else setVideo(false);
                }}
                disabled={video === isVideo}
                accessibilityRole="tab"
                accessibilityState={{ selected: video === isVideo }}
                style={styles.mode}
              >
                <Txt v="button" color={video === isVideo ? C.primary : C.text}>
                  {t(isVideo ? "media.video" : "media.photo")}
                </Txt>
              </Pressable>
            ))}
          </View>
        )}
        <View style={styles.controls}>
          <View style={styles.side} />
          <Pressable
            onPress={() => void (video ? film() : takePhoto())}
            disabled={!ready || busy}
            accessibilityRole="button"
            accessibilityLabel={t(video ? (recording ? "media.stop" : "media.record") : "media.take")}
            style={({ pressed }) => [styles.shutter, (pressed || !ready || busy) && { opacity: 0.5 }]}
          >
            <View style={[styles.shutterCore, video && { backgroundColor: C.danger }, recording && styles.stopCore]} />
          </Pressable>
          <View style={styles.side}>
            {recording ? null : (
              <AqaIconButton icon="camera-reverse" label={t("media.flip")} onPress={() => setFront(!front)} />
            )}
          </View>
        </View>
      </View>
    </View>
  );
}

const SCRIM = "rgba(0, 0, 0, 0.6)";
const styles = StyleSheet.create({
  flex: { flex: 1 },
  screen: { flex: 1, backgroundColor: C.background },
  top: { position: "absolute", start: T.spacing.sm, end: T.spacing.sm, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  round: { borderRadius: 24, backgroundColor: SCRIM },
  time: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 14, minHeight: 36, borderRadius: T.radii.pill, backgroundColor: SCRIM },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: C.danger },
  bottom: { position: "absolute", start: 0, end: 0, bottom: 0, gap: T.spacing.xs, paddingTop: T.spacing.sm, backgroundColor: SCRIM },
  modes: { flexDirection: "row", justifyContent: "center", gap: T.spacing.md },
  mode: { minHeight: 48, minWidth: 80, alignItems: "center", justifyContent: "center" },
  controls: { flexDirection: "row", alignItems: "center", justifyContent: "space-evenly" },
  side: { width: 48, height: 48 },
  shutter: { width: 76, height: 76, borderRadius: 38, borderWidth: 4, borderColor: C.text, alignItems: "center", justifyContent: "center" },
  shutterCore: { width: 58, height: 58, borderRadius: 29, backgroundColor: C.text },
  stopCore: { width: 30, height: 30, borderRadius: 6 },
});
