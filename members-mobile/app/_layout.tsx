import React, { useEffect, useRef } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { Slot, useRouter, useSegments } from "expo-router";
import { StatusBar } from "expo-status-bar";
import * as Notifications from "expo-notifications";
import { readPushData } from "../src/notifications/push";
import { MemberStoreProvider, useMemberStore } from "../src/state/MemberStore";
import { AqaTokens } from "../src/theme/tokens";

/**
 * Reacts to notifications: one arriving while the app is open reloads that swimmer's progress;
 * a tapped one (including the tap that opened the app) shows that swimmer's Progression tab.
 */
function PushBridge() {
  const router = useRouter();
  const { account, onProgressPush, onGroupPush, openSwimmerFromPush, loadNews, onChatPush } = useMemberStore();
  const lastResponse = Notifications.useLastNotificationResponse();
  const handledRef = useRef(new Set<string>());
  const signedIn = Boolean(account);

  useEffect(() => {
    if (!signedIn) return;
    const sub = Notifications.addNotificationReceivedListener((notification) => {
      const data = readPushData(notification);
      if (data.type === "progress" && data.swimmerId) onProgressPush(data.swimmerId);
      if (data.type === "group_request" && data.swimmerId) onGroupPush(data.swimmerId);
      if (data.type === "news") void loadNews(true);
      if (data.type === "chat" && data.threadId) onChatPush(data.threadId);
    });
    return () => sub.remove();
  }, [signedIn, onProgressPush, onGroupPush, loadNews, onChatPush]);

  useEffect(() => {
    if (!signedIn || !lastResponse) return;
    const id = lastResponse.notification.request.identifier;
    if (handledRef.current.has(id)) return;
    handledRef.current.add(id);
    const data = readPushData(lastResponse.notification);
    if (data.type === "progress" && data.swimmerId) {
      void openSwimmerFromPush(data.swimmerId).then(() => router.replace("/"));
    }
    if (data.type === "group_request" && data.swimmerId) {
      void openSwimmerFromPush(data.swimmerId).then(() => router.push("/groups"));
    }
    if (data.type === "news" && data.postId) {
      void loadNews(true);
      router.push(`/news/${data.postId}`);
    }
    if (data.type === "chat" && data.threadId) {
      onChatPush(data.threadId);
      router.push(`/chat/${data.threadId}`);
    }
  }, [signedIn, lastResponse, openSwimmerFromPush, loadNews, onChatPush, router]);

  return null;
}

function RootGate() {
  const { isBooting, isRtl, account, t } = useMemberStore();
  const segments = useSegments();
  const router = useRouter();

  // Signed out: only the login screen. Signed in: never the login screen.
  useEffect(() => {
    if (isBooting) return;
    const onLogin = segments[0] === "login";
    if (!account && !onLogin) router.replace("/login");
    else if (account && onLogin) router.replace("/");
  }, [isBooting, account, segments, router]);

  if (isBooting) {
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
      <Slot />
    </View>
  );
}

// expo-router already provides the safe-area context at the root, as in the coach app.
export default function RootLayout() {
  return (
    <MemberStoreProvider>
      <RootGate />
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
