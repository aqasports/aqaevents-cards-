import React, { useEffect, useState } from "react";
import { Animated, Easing, Pressable, StyleSheet, View, useAnimatedValue, useWindowDimensions } from "react-native";
import { useIsFocused } from "expo-router";
import { Accelerometer } from "expo-sensors";
import { useReduceMotion } from "./motion";
import { useAppActive } from "../social/media";

const MAX_TILT = 11;
const clamp = (v: number) => Math.max(-MAX_TILT, Math.min(MAX_TILT, v));

/** How strongly each card catches the light, and the colour it throws. */
const SHINE: Record<string, { strength: number; tint: string }> = {
  silver: { strength: 0.42, tint: "rgba(214, 228, 240, 0.35)" },
  gold: { strength: 0.62, tint: "rgba(255, 196, 64, 0.45)" },
  diamond: { strength: 0.72, tint: "rgba(120, 220, 255, 0.5)" },
};
const PLAIN = { strength: 0.3, tint: "rgba(255, 255, 255, 0.12)" };

/**
 * The card as an object: a tap turns it over in real 3D, it leans with the phone, and a band of light
 * crosses it. The motion sensor runs only while this screen is open and the app is in front.
 */
export function Card3D({
  front,
  back,
  tier,
  label,
  hint,
}: {
  front: React.ReactNode;
  back: React.ReactNode;
  tier: string | undefined;
  label: string;
  hint: string;
}) {
  const reduce = useReduceMotion();
  const active = useAppActive();
  const focused = useIsFocused();
  const live = active && focused && !reduce;
  const { width } = useWindowDimensions();
  const [flipped, setFlipped] = useState(false);
  const turn = useAnimatedValue(0);
  const tiltX = useAnimatedValue(0);
  const tiltY = useAnimatedValue(0);
  const sweep = useAnimatedValue(0);
  const shine = SHINE[tier ?? ""] ?? PLAIN;

  useEffect(() => {
    if (reduce) {
      turn.setValue(flipped ? 1 : 0);
      return;
    }
    const flip = Animated.spring(turn, { toValue: flipped ? 1 : 0, friction: 9, tension: 32, useNativeDriver: true });
    flip.start();
    return () => flip.stop();
  }, [flipped, reduce, turn]);

  // The light crosses once when the card appears and each time it turns.
  useEffect(() => {
    if (!live) return;
    sweep.setValue(0);
    const pass = Animated.timing(sweep, {
      toValue: 1,
      duration: 1500,
      delay: 200,
      easing: Easing.inOut(Easing.quad),
      useNativeDriver: true,
    });
    pass.start();
    return () => pass.stop();
  }, [live, flipped, sweep]);

  useEffect(() => {
    if (!live) return;
    // How the phone is held when the card opens is "straight".
    let rest: { x: number; y: number } | null = null;
    const lean = (value: Animated.Value, toValue: number) =>
      Animated.timing(value, { toValue, duration: 110, easing: Easing.out(Easing.quad), useNativeDriver: true }).start();
    Accelerometer.setUpdateInterval(60);
    const sub = Accelerometer.addListener(({ x, y }) => {
      rest ??= { x, y };
      lean(tiltY, clamp((x - rest.x) * 32));
      lean(tiltX, clamp((y - rest.y) * 32));
    });
    return () => {
      sub.remove();
      lean(tiltX, 0);
      lean(tiltY, 0);
    };
  }, [live, tiltX, tiltY]);

  const degrees = (value: Animated.Value) =>
    value.interpolate({ inputRange: [-MAX_TILT, MAX_TILT], outputRange: [`-${MAX_TILT}deg`, `${MAX_TILT}deg`] });
  // Faces change at the half turn, when the card is seen from the side.
  const face = (shownFirst: boolean) =>
    turn.interpolate({
      inputRange: [0, 0.499, 0.5, 1],
      outputRange: shownFirst ? [1, 1, 0, 0] : [0, 0, 1, 1],
      extrapolate: "clamp",
    });
  const light = Animated.add(
    sweep.interpolate({ inputRange: [0, 1], outputRange: [-width, width] }),
    // Leaning either way brings the light back across.
    tiltY.interpolate({ inputRange: [-MAX_TILT, 0, MAX_TILT], outputRange: [-width * 1.6, 0, -width * 1.6] })
  );

  const side = (content: React.ReactNode, isFront: boolean) => (
    <Animated.View
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.face,
        {
          opacity: face(isFront),
          transform: [
            { perspective: 900 },
            { rotateX: degrees(tiltX) },
            { rotateY: degrees(tiltY) },
            {
              rotateY: turn.interpolate({
                inputRange: [0, 1],
                outputRange: isFront ? ["0deg", "180deg"] : ["180deg", "360deg"],
              }),
            },
          ],
        },
      ]}
    >
      {content}
      {/* Front only: on the back it would cross the QR code while a coach scans it. */}
      {reduce || !isFront ? null : (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.light,
            {
              experimental_backgroundImage: `linear-gradient(90deg, rgba(255,255,255,0) 0%, ${shine.tint} 32%, rgba(255,255,255,${shine.strength}) 50%, ${shine.tint} 68%, rgba(255,255,255,0) 100%)`,
              transform: [{ translateX: light }, { rotate: "18deg" }],
            },
          ]}
        />
      )}
    </Animated.View>
  );

  return (
    <Pressable
      onPress={() => setFlipped((v) => !v)}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      style={styles.card}
    >
      {side(front, true)}
      {side(back, false)}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  // The printed card's layout is the same in Arabic: always left to right.
  card: { width: "100%", aspectRatio: 358 / 210, direction: "ltr" },
  face: { ...StyleSheet.absoluteFill, borderRadius: 12, overflow: "hidden" },
  light: { position: "absolute", top: "-40%", bottom: "-40%", left: "20%", width: "60%" },
});
