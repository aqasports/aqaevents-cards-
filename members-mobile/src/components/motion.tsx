import React, { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, StyleSheet, View, useAnimatedValue, type StyleProp, type ViewStyle } from "react-native";
import { Txt } from "./AqaUi";
import { aqaColors } from "../theme/tokens";

// Read once at start, so the first screen already knows.
let reduced = false;
void AccessibilityInfo.isReduceMotionEnabled().then((value) => {
  reduced = value;
});

/** The phone's "remove animations" setting. */
export function useReduceMotion(): boolean {
  const [reduce, setReduce] = useState(reduced);
  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setReduce);
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduce);
    return () => sub.remove();
  }, []);
  return reduce;
}

/** Content rises into place when it appears; `index` staggers a list. */
export function Rise({ index = 0, style, children }: { index?: number; style?: StyleProp<ViewStyle>; children: React.ReactNode }) {
  const reduce = useReduceMotion();
  const shown = useAnimatedValue(reduce ? 1 : 0);
  const delay = Math.min(index, 8) * 60;
  useEffect(() => {
    if (reduce) {
      shown.setValue(1);
      return;
    }
    const rise = Animated.timing(shown, { toValue: 1, duration: 320, delay, useNativeDriver: true });
    rise.start();
    return () => rise.stop();
  }, [reduce, shown, delay]);
  return (
    <Animated.View
      style={[
        style,
        { opacity: shown, transform: [{ translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [18, 0] }) }] },
      ]}
    >
      {children}
    </Animated.View>
  );
}

/** A number that counts from what it last showed to its new value. Give the final value to screen readers on the parent. */
export function CountUp({
  value,
  format,
  duration = 1000,
  ...text
}: Omit<React.ComponentProps<typeof Txt>, "children"> & { value: number; format: (value: number) => string; duration?: number }) {
  const reduce = useReduceMotion();
  const last = useRef(0);
  const [shown, setShown] = useState(reduce ? value : 0);
  useEffect(() => {
    if (reduce) {
      last.current = value;
      setShown(value);
      return;
    }
    const from = last.current;
    const startedAt = Date.now();
    let frame = 0;
    const step = () => {
      const k = Math.min(1, (Date.now() - startedAt) / duration);
      last.current = Math.round(from + (value - from) * (1 - (1 - k) ** 3));
      setShown(last.current);
      if (k < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value, reduce, duration]);
  return (
    <Txt numberOfLines={1} adjustsFontSizeToFit {...text}>
      {format(shown)}
    </Txt>
  );
}

/** Bar that fills to `ratio` (0 to 1). */
export function FillBar({ ratio, color }: { ratio: number; color: string }) {
  const reduce = useReduceMotion();
  const fill = useAnimatedValue(0);
  useEffect(() => {
    if (reduce) {
      fill.setValue(ratio);
      return;
    }
    // Width is a layout property: the native driver cannot move it.
    const grow = Animated.timing(fill, { toValue: ratio, duration: 1000, useNativeDriver: false });
    grow.start();
    return () => grow.stop();
  }, [ratio, reduce, fill]);
  return (
    <View style={styles.track} importantForAccessibility="no-hide-descendants">
      <Animated.View
        style={[
          styles.fill,
          { backgroundColor: color, width: fill.interpolate({ inputRange: [0, 1], outputRange: ["0%", "100%"] }) },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  track: { height: 10, borderRadius: 2, overflow: "hidden", backgroundColor: aqaColors.border },
  fill: { height: "100%" },
});
