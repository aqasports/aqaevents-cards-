import React, { useEffect, useRef, useState } from "react";
import { AppState, Linking, Modal, StyleSheet, View } from "react-native";
import { CameraView, useCameraPermissions } from "expo-camera";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AqaIslandButton, Txt } from "./AqaUi";
import { cardTokenFromQr } from "../contract";
import { useMemberStore } from "../state/MemberStore";
import { AqaTokens, aqaColors } from "../theme/tokens";

/** "Scan my card": opens the camera and gives back the code of the first AQA Swim card it reads. */
export function CardScanButton({
  label,
  loading,
  disabled,
  onCard,
}: {
  label: string;
  loading: boolean;
  disabled?: boolean;
  onCard: (cardToken: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <AqaIslandButton label={label} icon="qr-code-outline" loading={loading} disabled={disabled} onPress={() => setOpen(true)} />
      {open ? (
        <Scanner
          onClose={() => setOpen(false)}
          onCard={(cardToken) => {
            setOpen(false);
            onCard(cardToken);
          }}
        />
      ) : null}
    </>
  );
}

function Scanner({ onClose, onCard }: { onClose: () => void; onCard: (cardToken: string) => void }) {
  const { t, isRtl } = useMemberStore();
  const insets = useSafeAreaInsets();
  const [permission, requestPermission, readPermission] = useCameraPermissions();
  const [wrongCode, setWrongCode] = useState<"scan.wrong_code" | "scan.old_sticker" | null>(null);
  // The camera reports the same card many times per second.
  const done = useRef(false);

  const canAsk = Boolean(permission && !permission.granted && permission.canAskAgain);
  const asked = useRef(false);
  useEffect(() => {
    if (!canAsk || asked.current) return;
    asked.current = true;
    void requestPermission();
  }, [canAsk, requestPermission]);

  // Coming back from the phone's settings, where the camera may just have been allowed.
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void readPermission();
    });
    return () => sub.remove();
  }, [readPermission]);

  const handleScan = ({ data }: { data: string }) => {
    if (done.current) return;
    const cardToken = cardTokenFromQr(data);
    if (!cardToken) {
      // Stickers printed before the swimmer had a card hold only the public number: never a way in.
      setWrongCode(/\/swim\/profile\//.test(data) ? "scan.old_sticker" : "scan.wrong_code");
      return;
    }
    done.current = true;
    onCard(cardToken);
  };

  const denied = Boolean(permission && !permission.granted);
  return (
    <Modal visible animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      {/* A Modal does not inherit the reading direction set at the root. */}
      <View
        style={[
          styles.root,
          { direction: isRtl ? "rtl" : "ltr", paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 },
        ]}
      >
        <Txt v="heading" accessibilityRole="header" style={styles.center}>
          {t("scan.title")}
        </Txt>
        <View style={styles.camera}>
          {permission?.granted ? (
            <CameraView
              style={StyleSheet.absoluteFill}
              barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
              onBarcodeScanned={handleScan}
            />
          ) : null}
        </View>
        <Txt
          color={denied || wrongCode ? aqaColors.warning : aqaColors.textMuted}
          style={styles.center}
          accessibilityLiveRegion="polite"
        >
          {t(denied ? "scan.camera_needed" : (wrongCode ?? "scan.hint"))}
        </Txt>
        <View style={{ gap: AqaTokens.spacing.sm }}>
          {denied ? (
            <AqaIslandButton
              label={t("scan.camera_allow")}
              icon="camera-outline"
              onPress={() => void (permission?.canAskAgain ? requestPermission() : Linking.openSettings())}
            />
          ) : null}
          <AqaIslandButton label={t("cards.close")} secondary onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    gap: AqaTokens.spacing.md,
    paddingHorizontal: AqaTokens.spacing.md,
    backgroundColor: aqaColors.background,
  },
  center: { textAlign: "center" },
  camera: {
    flex: 1,
    overflow: "hidden",
    borderRadius: AqaTokens.radii.md,
    borderWidth: 1,
    borderColor: aqaColors.borderAccent,
    backgroundColor: aqaColors.surfaceSunken,
  },
});
