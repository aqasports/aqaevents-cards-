import React, { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, StyleSheet, Vibration, View, useAnimatedValue } from "react-native";
import { usePathname } from "expo-router";
import { Txt } from "./AqaUi";
import { CountUp } from "./motion";
import type { MemberMoney } from "../contract";
import { formatAmount } from "../i18n/format";
import { useMemberStore } from "../state/MemberStore";
import { moneyState } from "../state/money";

const RED = "#FF2438";
// Once per opening of the app.
let played = false;

const to = (value: Animated.Value, toValue: number, duration: number) =>
  Animated.timing(value, { toValue, duration, useNativeDriver: true });

/**
 * The hit of a video game, for a swimmer who owes for a month already started: red edges, a shake, a vibration and
 * the amount counting up. Only from amounts the server just sent, never from saved ones, and never while
 * staff checks a payment. Two soft pulses: children use this app, and more than 3 flashes a second is unsafe.
 */
export function HitEffect({ children }: { children: React.ReactNode }) {
  const { progress, progressIsFresh, t } = useMemberStore();
  const onHome = usePathname() === "/";
  const [hit, setHit] = useState<MemberMoney | null>(null);
  const edges = useAnimatedValue(0);
  const shake = useAnimatedValue(0);
  const panel = useAnimatedValue(0);
  const running = useRef<Animated.CompositeAnimation | null>(null);

  const due = progress && progressIsFresh && moneyState(progress) === "due" && progress.money?.startedDue ? progress.money : null;

  useEffect(() => {
    if (!due || !onHome || played) return;
    played = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      // The red card on Home already says it.
      if (reduce) return;
      setHit(due);
      Vibration.vibrate([0, 80, 110, 180]);
      running.current = Animated.parallel([
        Animated.sequence([
          to(edges, 1, 110),
          to(edges, 0.35, 420),
          to(edges, 0.95, 160),
          to(edges, 0.45, 600),
          Animated.delay(900),
          to(edges, 0, 450),
        ]),
        Animated.sequence([-12, 11, -9, 7, -5, 3, 0].map((x) => to(shake, x, 48))),
        Animated.sequence([to(panel, 1, 220), Animated.delay(2000), to(panel, 0, 420)]),
      ]);
      running.current.start(() => setHit(null));
    });
  }, [due, onHome, edges, shake, panel]);

  useEffect(
    () => () => {
      running.current?.stop();
      Vibration.cancel();
    },
    []
  );

  return (
    <View style={styles.root}>
      <Animated.View style={[styles.root, { transform: [{ translateX: shake }] }]}>{children}</Animated.View>
      {hit ? (
        // Touches go through: the app stays usable. Screen readers get the red card instead.
        <View style={StyleSheet.absoluteFill} pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          <Animated.View style={[StyleSheet.absoluteFill, styles.edges, { opacity: edges }]} />
          <View style={styles.center}>
            <Animated.View
              style={[
                styles.panel,
                { opacity: panel, transform: [{ scale: panel.interpolate({ inputRange: [0, 1], outputRange: [1.35, 1] }) }] },
              ]}
            >
              <Txt v="heading">{t("money.left")}</Txt>
              <CountUp
                v="hero"
                color={RED}
                value={hit.leftDA}
                duration={1300}
                format={(value) => t("money.da", { amount: formatAmount(value) })}
              />
            </Animated.View>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  edges: {
    borderWidth: 3,
    borderColor: RED,
    experimental_backgroundImage: "radial-gradient(ellipse farthest-corner at center, rgba(200, 0, 24, 0) 42%, rgba(220, 0, 28, 0.55) 74%, rgba(255, 20, 45, 0.95) 100%)",
  },
  center: { flex: 1, justifyContent: "center" },
  panel: {
    alignItems: "center",
    gap: 4,
    paddingVertical: 22,
    paddingHorizontal: 16,
    borderTopWidth: 2,
    borderBottomWidth: 2,
    borderColor: RED,
    backgroundColor: "rgba(10, 0, 2, 0.9)",
  },
});
