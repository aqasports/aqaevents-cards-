import React, { useEffect, useRef } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { Stack, useRouter, useSegments } from "expo-router";
import { StatusBar } from "expo-status-bar";
import * as Notifications from "expo-notifications";
import {
  useFonts,
  BarlowCondensed_600SemiBold,
  BarlowCondensed_700Bold,
  BarlowCondensed_800ExtraBold,
} from "@expo-google-fonts/barlow-condensed";
import {
  Barlow_400Regular,
  Barlow_500Medium,
  Barlow_600SemiBold,
  Barlow_700Bold,
} from "@expo-google-fonts/barlow";
import { HitEffect } from "../src/components/HitEffect";
import { readPushData } from "../src/notifications/push";
import { DialogHost } from "../src/social";
import { MemberStoreProvider, useMemberStore } from "../src/state/MemberStore";
import { AQA_ARABIC_FONT_FILES, AqaTokens } from "../src/theme/tokens";

/**
 * Reacts to notifications: one arriving while the app is open reloads that swimmer's progress;
 * a tapped one (including the tap that opened the app) shows that swimmer's Suivi tab.
 */
function PushBridge() {
  const router = useRouter();
  const { account, onProgressPush, onGroupPush, openSwimmerFromPush, onNewsPush, onChatPush } = useMemberStore();
  const lastResponse = Notifications.useLastNotificationResponse();
  const handledRef = useRef(new Set<string>());
  const signedIn = Boolean(account);

  useEffect(() => {
    if (!signedIn) return;
    const sub = Notifications.addNotificationReceivedListener((notification) => {
      const data = readPushData(notification);
      if (data.type === "progress" && data.swimmerId) onProgressPush(data.swimmerId);
      // Both answers change what the swimmer has: groups, plan or payments.
      if ((data.type === "group_request" || data.type === "member_request") && data.swimmerId) onGroupPush(data.swimmerId);
      if (data.type === "news" || data.type === "yell") onNewsPush();
      if (data.type === "chat" && data.threadId) onChatPush(data.threadId);
    });
    return () => sub.remove();
  }, [signedIn, onProgressPush, onGroupPush, onNewsPush, onChatPush]);

  useEffect(() => {
    if (!signedIn || !lastResponse) return;
    const id = lastResponse.notification.request.identifier;
    if (handledRef.current.has(id)) return;
    handledRef.current.add(id);
    const data = readPushData(lastResponse.notification);
    if (data.type === "progress" && data.swimmerId) {
      void openSwimmerFromPush(data.swimmerId).then(() => router.replace("/suivi"));
    }
    if (data.type === "group_request" && data.swimmerId) {
      void openSwimmerFromPush(data.swimmerId).then(() => router.push("/groups"));
    }
    if (data.type === "member_request" && data.swimmerId) {
      const swimmerId = data.swimmerId;
      void openSwimmerFromPush(swimmerId).then(() => {
        onGroupPush(swimmerId);
        router.push("/payment");
      });
    }
    if (data.type === "session_reminder" && data.swimmerId) {
      void openSwimmerFromPush(data.swimmerId).then(() => router.navigate("/"));
    }
    if (data.type === "renewal_reminder" && data.swimmerId) {
      void openSwimmerFromPush(data.swimmerId).then(() => router.navigate("/cards"));
    }
    if (data.type === "news" && data.postId) {
      onNewsPush();
      router.push(`/news/${data.postId}`);
    }
    if (data.type === "yell") {
      onNewsPush();
      router.navigate("/");
    }
    if (data.type === "chat" && data.threadId) {
      onChatPush(data.threadId);
      router.push(`/chat/${data.threadId}`);
    }
  }, [signedIn, lastResponse, openSwimmerFromPush, onGroupPush, onNewsPush, onChatPush, router]);

  return null;
}

function RootGate({ fontsReady }: { fontsReady: boolean }) {
  const { isBooting, isRtl, account, t } = useMemberStore();
  const segments = useSegments();
  const router = useRouter();

  // Signed out: only the login screen. Signed in: never the login screen.
  useEffect(() => {
    if (isBooting) return;
    const onLogin = segments[0] === "login";
    if (!account && !onLogin) {
      // The session can end several screens deep: nothing may stay under the sign-in screen.
      if (router.canDismiss()) router.dismissAll();
      router.replace("/login");
    }
    else if (account && onLogin) {
      router.replace("/");
      // Asked once, right after signing in: a password is the way back on another phone.
      if (account.hasPassword === false) router.push("/password");
    }
  }, [isBooting, account, segments, router]);

  if (isBooting || !fontsReady) {
    return (
      <View style={styles.centered} accessible accessibilityLabel={t("common.loading")}>
        <ActivityIndicator size="large" color={AqaTokens.colors.primary} />
      </View>
    );
  }

  return (
    <View style={[styles.root, { direction: isRtl ? "rtl" : "ltr" }]}>
      <StatusBar style="light" />
      <PushBridge />
      {/* A stack, not a Slot: a Slot destroyed the screen underneath, so coming back from a post
          started the feed again from the top. */}
      <HitEffect>
        <Stack
          screenOptions={{
            headerShown: false,
            animation: isRtl ? "slide_from_left" : "slide_from_right",
            contentStyle: { backgroundColor: AqaTokens.colors.background },
          }}
        />
      </HitEffect>
      <DialogHost />
    </View>
  );
}

// expo-router already provides the safe-area context at the root, as in the coach app.
export default function RootLayout() {
  // Bundled with the app, so this resolves almost at once. If a font fails to load the app still
  // opens: text then uses the system font instead of blocking the member on a spinner.
  const [fontsLoaded, fontError] = useFonts({
    BarlowCondensed_600SemiBold,
    BarlowCondensed_700Bold,
    BarlowCondensed_800ExtraBold,
    Barlow_400Regular,
    Barlow_500Medium,
    Barlow_600SemiBold,
    Barlow_700Bold,
    ...AQA_ARABIC_FONT_FILES,
  });
  return (
    <MemberStoreProvider>
      <RootGate fontsReady={fontsLoaded || Boolean(fontError)} />
    </MemberStoreProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: AqaTokens.colors.background,
  },
  centered: {
    flex: 1,
    backgroundColor: AqaTokens.colors.background,
    alignItems: "center",
    justifyContent: "center",
  },
});
