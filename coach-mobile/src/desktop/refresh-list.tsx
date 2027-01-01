import React, { useEffect, useRef } from "react";
import { StyleSheet, View, type RefreshControlProps } from "react-native";
import { usePathname } from "expo-router";
import { AqaIconButton } from "../components/AqaUi";
import { useCoachStore } from "../state/CoachStore";
import { aqaColors as C } from "../theme/tokens";

/** A mouse cannot pull a list down: F5 does the same, and a button where the header has none. */
export default function RefreshList({ refreshing, onRefresh, style, children }: RefreshControlProps & { children?: React.ReactNode }) {
  const { t } = useCoachStore();
  const path = usePathname();
  const box = useRef<React.ComponentRef<typeof View>>(null);
  const latest = useRef({ refreshing, onRefresh });
  latest.current = { refreshing, onRefresh };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Screens under this one stay mounted but hidden.
      const shown = (box.current as unknown as HTMLElement | null)?.offsetParent;
      if (e.key === "F5" && shown && !latest.current.refreshing) latest.current.onRefresh?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // A conversation is a list turned upside down: turning this frame too would turn the messages back.
  const { transform: _turned, ...frame } = StyleSheet.flatten(style) ?? {};
  return (
    <View ref={box} style={frame}>
      {children}
      {path.startsWith("/messages") ? (
        // In a conversation the newest message is at the bottom: the button stays clear of it.
        <View style={[styles.button, path === "/messages" ? styles.low : styles.high]}>
          <AqaIconButton icon="refresh" label={t("common.refresh")} busy={refreshing} onPress={() => onRefresh?.()} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  button: { position: "absolute", end: 12, borderRadius: 24, backgroundColor: C.surfaceControl, borderWidth: 1, borderColor: C.borderStrong },
  low: { bottom: 12 },
  high: { top: 12 },
});
