import React, { useEffect, useRef, useSyncExternalStore } from "react";
import { AccessibilityInfo, Animated, Modal, Pressable, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Button, C, Icon, R, S, Txt, useHost } from "./host";
import { useSay } from "./texts";

/**
 * The app's own question box and short message, used in place of every system popup.
 * `if (await ask({ title, confirm })) ...`, `void tell(title, body)`, `toast(text)`.
 */
interface Question {
  title: string;
  body?: string;
  /** Text of the action. Without it the box only informs and has one OK button. */
  confirm?: string;
  danger?: boolean;
}
interface Toast {
  text: string;
  tone: "good" | "bad";
}

let questions: Array<Question & { answer: (yes: boolean) => void }> = [];
let message: Toast | null = null;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export function ask(question: Question): Promise<boolean> {
  return new Promise((answer) => {
    questions = [...questions, { ...question, answer }];
    changed();
  });
}

export function tell(title: string, body?: string): Promise<boolean> {
  return ask({ title, body });
}

export function toast(text: string, tone: Toast["tone"] = "good"): void {
  message = { text, tone };
  changed();
}

function reply(yes: boolean) {
  const [current, ...rest] = questions;
  questions = rest;
  changed();
  current?.answer(yes);
}

const TOAST_MS = 4_500;

function ToastView({ item }: { item: Toast }) {
  const insets = useSafeAreaInsets();
  const opacity = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(item.text);
    const show = Animated.sequence([
      Animated.timing(opacity, { toValue: 1, duration: 160, useNativeDriver: true }),
      Animated.delay(TOAST_MS),
      Animated.timing(opacity, { toValue: 0, duration: 200, useNativeDriver: true }),
    ]);
    show.start(({ finished }) => {
      if (finished && message === item) {
        message = null;
        changed();
      }
    });
    return () => show.stop();
  }, [item, opacity]);
  const good = item.tone === "good";
  return (
    <Animated.View pointerEvents="none" style={[styles.toastArea, { bottom: insets.bottom + 84, opacity }]}>
      <View style={styles.toast}>
        <Icon name={good ? "checkmark-circle" : "alert-circle"} color={good ? C.success : C.danger} />
        <Txt v="strong" style={{ flexShrink: 1 }}>
          {item.text}
        </Txt>
      </View>
    </Animated.View>
  );
}

/** Mounted once at the root of the app (and again on its lock screen). */
export function DialogHost() {
  const question = useSyncExternalStore(subscribe, () => questions[0] ?? null);
  const toasted = useSyncExternalStore(subscribe, () => message);
  const { isRtl } = useHost();
  const say = useSay();
  // Keeps the words on screen while the box fades out.
  const last = useRef(question);
  if (question) last.current = question;
  const shown = question ?? last.current;

  // Signed out or locked: a question about a swimmer must not appear on the next screen.
  useEffect(
    () => () => {
      const open = questions;
      questions = [];
      message = null;
      open.forEach((q) => q.answer(false));
    },
    []
  );

  return (
    <>
      {toasted ? <ToastView key={toasted.text} item={toasted} /> : null}
      <Modal
        visible={question !== null}
        transparent
        animationType="fade"
        statusBarTranslucent
        navigationBarTranslucent
        onRequestClose={() => reply(false)}
      >
        {/* A Modal sits outside the app's root view: the reading direction is set again here. */}
        <View style={[styles.backdrop, { direction: isRtl ? "rtl" : "ltr" }]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={() => reply(false)} accessible={false} importantForAccessibility="no" />
          {shown ? (
            <View style={styles.box} accessibilityViewIsModal accessibilityRole="alert">
              <Txt v="heading" accessibilityRole="header">
                {shown.title}
              </Txt>
              {shown.body ? <Txt color={C.textMuted}>{shown.body}</Txt> : null}
              <View style={styles.actions}>
                {shown.confirm ? (
                  <Button kind="secondary" label={say("cancel")} onPress={() => reply(false)} style={styles.flex} />
                ) : null}
                <Button
                  kind={shown.danger ? "danger" : "primary"}
                  label={shown.confirm ?? say("ok")}
                  onPress={() => reply(true)}
                  style={styles.flex}
                />
              </View>
            </View>
          ) : null}
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  backdrop: { flex: 1, justifyContent: "center", padding: S.lg, backgroundColor: "rgba(0, 0, 0, 0.72)" },
  box: {
    alignSelf: "center",
    width: "100%",
    maxWidth: 420,
    gap: S.xs,
    padding: 20,
    borderRadius: R.md,
    borderWidth: 1,
    borderColor: C.borderStrong,
    backgroundColor: C.surface,
  },
  actions: { flexDirection: "row", gap: S.xs, marginTop: S.md },
  toastArea: { position: "absolute", start: S.md, end: S.md, alignItems: "center" },
  toast: {
    flexDirection: "row",
    alignItems: "center",
    gap: S.xs,
    maxWidth: 480,
    minHeight: 48,
    paddingHorizontal: S.md,
    paddingVertical: S.sm,
    borderRadius: R.md,
    borderWidth: 1,
    borderColor: C.borderStrong,
    backgroundColor: C.surfaceControl,
  },
});
