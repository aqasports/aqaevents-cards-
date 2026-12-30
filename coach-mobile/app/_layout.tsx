import React, { useEffect, useRef } from "react";
import { Image, StyleSheet, View } from "react-native";
import { Stack, usePathname, useRouter, useSegments } from "expo-router";
import { useFonts } from "expo-font";
import { StatusBar } from "expo-status-bar";
import * as Notifications from "expo-notifications";
import { AQA_IMAGES } from "../src/assets/badges";
import { AqaButton, AqaLoading, Txt } from "../src/components/AqaUi";
import { readCoachPush } from "../src/notifications/push";
import { ask, DialogHost, feedChanged } from "../src/social";
import { CoachStoreProvider, useCoachStore } from "../src/state/CoachStore";
import { AQA_FONT_FILES, AqaTokens, aqaColors } from "../src/theme/tokens";

/**
 * A tapped notification (including the tap that opened the app) opens its conversation or post; a
 * YELL shows at the top of the tabs.
 * Rendered only once the coach is signed in and unlocked, so a tap made while locked waits for unlock.
 */
function PushBridge() {
  const router = useRouter();
  const pathname = usePathname();
  const { onChatPush, loadYells } = useCoachStore();
  const lastResponse = Notifications.useLastNotificationResponse();
  const handledRef = useRef(new Set<string>());

  useEffect(() => {
    if (!lastResponse) return;
    const id = lastResponse.notification.request.identifier;
    if (handledRef.current.has(id)) return;
    handledRef.current.add(id);
    const push = readCoachPush(lastResponse.notification);
    if (push?.type === "feed") {
      feedChanged();
      router.push(`/feed/${push.postId}`);
      return;
    }
    if (push?.type === "yell") {
      void loadYells().catch(() => {});
      return;
    }
    if (push?.type !== "chat") return;
    const { threadId } = push;
    onChatPush(threadId);
    // From one conversation to another: replace it, so a hidden one is never marked as read.
    if (/^\/messages\/./.test(pathname)) router.replace(`/messages/${threadId}`);
    else router.push(`/messages/${threadId}`);
  }, [lastResponse, onChatPush, loadYells, pathname, router]);

  return null;
}

function RootNavigationGate({ fontsReady }: { fontsReady: boolean }) {
  const {
    isBooting,
    user,
    isBiometricLocked,
    unlockWithBiometrics,
    signOut,
    isRtl,
    t,
  } = useCoachStore();
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    if (isBooting) return;
    const onLoginRoute = segments[0] === "login";
    if (!user && !onLoginRoute) {
      // The session can end several screens deep: nothing may stay under the sign-in screen.
      if (router.canDismiss()) router.dismissAll();
      router.replace("/login");
    } else if (user && onLoginRoute) {
      router.replace("/(tabs)");
    }
  }, [isBooting, user, segments, router]);

  if (isBooting || !fontsReady) {
    return (
      <View style={styles.root}>
        <AqaLoading />
      </View>
    );
  }

  if (user && isBiometricLocked) {
    return (
      <View style={[styles.root, styles.lock, { direction: isRtl ? "rtl" : "ltr" }]}>
        <StatusBar style="light" />
        <Image source={AQA_IMAGES.coachLogo} style={styles.lockLogo} accessible={false} />
        <Txt v="screen" accessibilityRole="header">
          {t("app.title")}
        </Txt>
        <Txt color={aqaColors.textMuted} style={styles.lockHint}>
          {t("auth.locked_hint")}
        </Txt>
        <AqaButton
          label={t("auth.biometric_unlock")}
          icon="finger-print"
          onPress={() => void unlockWithBiometrics()}
          style={styles.lockButton}
        />
        <AqaButton
          label={t("auth.logout")}
          kind="secondary"
          onPress={() =>
            void ask({
              title: t("auth.logout"),
              body: t("auth.lock_signout_warning"),
              confirm: t("auth.logout"),
              danger: true,
            }).then((yes) => {
              if (yes) void signOut();
            })
          }
          style={styles.lockButton}
        />
        <DialogHost />
      </View>
    );
  }

  return (
    <View style={[styles.root, { direction: isRtl ? "rtl" : "ltr" }]}>
      <StatusBar style="light" />
      {user ? <PushBridge /> : null}
      {/* A stack, not a Slot: a Slot destroyed the screen underneath, so opening a swimmer's file
          from an attendance sheet threw away the marks that were not saved yet. */}
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: aqaColors.background } }} />
      <DialogHost />
    </View>
  );
}

export default function RootLayout() {
  // Bundled with the app. If a font fails to load the app still opens, with the system font.
  const [fontsLoaded, fontError] = useFonts(AQA_FONT_FILES);
  return (
    <CoachStoreProvider>
      <RootNavigationGate fontsReady={fontsLoaded || Boolean(fontError)} />
    </CoachStoreProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: aqaColors.background },
  lock: { alignItems: "center", justifyContent: "center", padding: AqaTokens.spacing.lg },
  lockLogo: { width: 180, height: 180 },
  lockHint: { textAlign: "center", maxWidth: 320, marginBottom: AqaTokens.spacing.lg },
  lockButton: { alignSelf: "stretch", marginTop: AqaTokens.spacing.xs },
});
