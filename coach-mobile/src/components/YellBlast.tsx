import React, { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Easing, Modal, Platform, Pressable, StyleSheet, Vibration, View } from "react-native";
import { useCoachStore } from "../state/CoachStore";
import { AqaTokens as T, aqaColors as C } from "../theme/tokens";
import { Icon, Txt } from "./AqaUi";

// Pairs of pause and vibration: two short knocks, the shout, its echo. iOS only has one fixed buzz.
const SHOUT = Platform.OS === "android" ? [0, 90, 60, 90, 60, 650, 110, 260] : [0, 450, 450];
const WAVES = [0, 1, 2, 3, 4];
const STAY_MS = 2600;

/** Full-screen shout, shown only once the server has accepted the YELL. A tap closes it early. */
export function YellBlast({ body, audience, onDone }: { body: string; audience: string; onDone: () => void }) {
  const { t, isRtl } = useCoachStore();
  const [calm, setCalm] = useState(false);
  const screen = useRef(new Animated.Value(0)).current;
  const punch = useRef(new Animated.Value(0)).current;
  const shake = useRef(new Animated.Value(0)).current;
  const words = useRef(new Animated.Value(0)).current;
  const waves = useRef(WAVES.map(() => new Animated.Value(0))).current;
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    let running: Animated.CompositeAnimation | null = null;
    let gone = false;
    const to = (value: Animated.Value, toValue: number, duration: number, easing = Easing.out(Easing.cubic)) =>
      Animated.timing(value, { toValue, duration, easing, useNativeDriver: true });

    Vibration.vibrate(SHOUT);
    AccessibilityInfo.announceForAccessibility(`${t("yell.sent")} ${audience}`);
    void AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => false)
      .then((reduced) => {
        if (gone) return;
        setCalm(reduced);
        if (reduced) {
          punch.setValue(1);
          words.setValue(1);
        }
        running = Animated.sequence([
          Animated.parallel([
            to(screen, 1, 120),
            ...(reduced
              ? []
              : [
                  Animated.spring(punch, { toValue: 1, friction: 4, tension: 140, useNativeDriver: true }),
                  Animated.sequence([Animated.delay(180), to(shake, 1, 900, Easing.linear)]),
                  Animated.stagger(170, waves.map((wave) => to(wave, 1, 1100))),
                  Animated.sequence([Animated.delay(260), to(words, 1, 260)]),
                ]),
          ]),
          Animated.delay(STAY_MS - (reduced ? 0 : 1000)),
          to(screen, 0, 220),
        ]);
        running.start(({ finished }) => {
          if (finished) done.current();
        });
      });
    return () => {
      gone = true;
      running?.stop();
      Vibration.cancel();
    };
    // Plays once per YELL: the page mounts it again for the next one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Starts and ends upright, and dies out in between.
  const steps = 16;
  const range = Array.from({ length: steps + 1 }, (_, i) => i / steps);
  const swing = (size: number) => range.map((at, i) => (i === 0 || i === steps ? 0 : (i % 2 ? 1 : -1) * size * (1 - at)));
  const shaken = {
    transform: [
      { translateX: shake.interpolate({ inputRange: range, outputRange: swing(16) }) },
      { rotate: shake.interpolate({ inputRange: range, outputRange: swing(9).map((deg) => `${deg}deg`) }) },
      { scale: punch.interpolate({ inputRange: [0, 1], outputRange: [0.2, 1] }) },
    ],
  };

  return (
    <Modal visible transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={onDone}>
      {/* A Modal sits outside the app's root view: the reading direction is set again here. */}
      <Animated.View style={[styles.screen, { opacity: screen, direction: isRtl ? "rtl" : "ltr" }]}>
        <Pressable style={styles.fill} onPress={onDone} accessibilityRole="button" accessibilityLabel={t("yell.sent")}>
          <View style={styles.centre}>
            {calm
              ? null
              : waves.map((wave, i) => (
                  <Animated.View
                    key={WAVES[i]}
                    style={[
                      styles.wave,
                      {
                        opacity: wave.interpolate({ inputRange: [0, 0.05, 1], outputRange: [0, 0.75, 0] }),
                        transform: [{ scale: wave.interpolate({ inputRange: [0, 1], outputRange: [0.5, 5] }) }],
                      },
                    ]}
                  />
                ))}
            <Animated.View style={[styles.horn, shaken]}>
              <Icon name="megaphone" size={92} color={C.warning} />
            </Animated.View>
          </View>
          <Animated.View
            style={[
              styles.words,
              {
                opacity: words,
                transform: [{ scale: words.interpolate({ inputRange: [0, 1], outputRange: [1.6, 1] }) }],
              },
            ]}
          >
            <Txt v="hero" color={C.onPrimary} numberOfLines={1} adjustsFontSizeToFit style={[styles.text, styles.title]}>
              {t("yell.sent")}
            </Txt>
            <Txt v="heading" color={C.onPrimary} style={styles.text}>
              {audience}
            </Txt>
            <Txt v="strong" color={C.onPrimary} numberOfLines={4} style={styles.text}>
              {body}
            </Txt>
          </Animated.View>
        </Pressable>
      </Animated.View>
    </Modal>
  );
}

const HORN = 168;
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.warning, overflow: "hidden" },
  fill: { flex: 1, alignItems: "center", justifyContent: "center", gap: T.spacing.xl, padding: T.spacing.lg },
  centre: { width: HORN, height: HORN, alignItems: "center", justifyContent: "center" },
  wave: { position: "absolute", width: HORN, height: HORN, borderRadius: HORN / 2, borderWidth: 5, borderColor: C.onPrimary },
  horn: { width: HORN, height: HORN, borderRadius: HORN / 2, alignItems: "center", justifyContent: "center", backgroundColor: C.onPrimary },
  words: { alignItems: "center", gap: T.spacing.xs, maxWidth: 420 },
  text: { textAlign: "center" },
  // The role's line is as tall as its letters: a single line would cut the tail of the "y".
  title: { paddingBottom: 10 },
});
