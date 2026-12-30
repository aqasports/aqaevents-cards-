import React from "react";
import { Image, Modal, StatusBar, StyleSheet, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AqaIslandButton, Txt } from "./AqaUi";
import { useMemberStore } from "../state/MemberStore";

const INK = "#000000";

/** The card's code full screen, black on white so any scanner reads it. The code is on the phone: works offline. */
export function QrModal({
  visible,
  onClose,
  name,
  code,
  qrDataUrl,
  hint,
}: {
  visible: boolean;
  onClose: () => void;
  name: string;
  code: string;
  qrDataUrl: string;
  hint: string;
}) {
  const { t, isRtl } = useMemberStore();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const size = Math.min(width - 48, height * 0.5);
  return (
    <Modal visible={visible} animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <StatusBar barStyle="dark-content" />
      {/* A Modal does not inherit the reading direction set at the root. */}
      <View
        style={[
          styles.root,
          { direction: isRtl ? "rtl" : "ltr", paddingTop: insets.top + 24, paddingBottom: insets.bottom + 24 },
        ]}
      >
        <View style={{ alignItems: "center", gap: 2 }}>
          <Txt v="screen" color={INK} style={styles.center} numberOfLines={2}>
            {name}
          </Txt>
          <Txt v="heading" color={INK}>
            {code}
          </Txt>
        </View>
        <Image source={{ uri: qrDataUrl }} style={{ width: size, height: size }} accessibilityLabel={`QR ${code}`} />
        <Txt color={INK} style={[styles.center, { maxWidth: 320 }]}>
          {hint}
        </Txt>
        <AqaIslandButton label={t("cards.close")} onPress={onClose} style={{ alignSelf: "stretch" }} />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 24 },
  center: { textAlign: "center" },
});
