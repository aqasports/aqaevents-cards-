import React from "react";
import { Pressable, StyleSheet, View, type ColorValue } from "react-native";
import { Tabs, useRouter, useSegments } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Txt, type AqaIconName } from "../../src/components/AqaUi";
import { useReduceMotion } from "../../src/components/motion";
import { memberApiClient } from "../../src/api/client";
import { YellBanner } from "../../src/social";
import { useMemberStore } from "../../src/state/MemberStore";
import { AqaTokens, aqaColors, aqaType } from "../../src/theme/tokens";

const TAB_BAR_HEIGHT = 68;

/**
 * Outline icon when inactive, filled when active: one icon family, one style per state.
 * The active tab also gets a short cyan bar along the top edge of the tab bar.
 */
function tabIcon(outline: AqaIconName, filled: AqaIconName) {
  function TabIcon({ focused, color }: { focused: boolean; color: ColorValue }) {
    return (
      <View style={styles.tabIconWrap}>
        {focused ? <View style={styles.tabIndicator} /> : null}
        <Ionicons
          name={focused ? filled : outline}
          size={AqaTokens.icon.lg}
          // The tab navigator passes the active/inactive tint colours set below, which are strings.
          color={color as string}
        />
      </View>
    );
  }
  return TabIcon;
}

const TITLES: Record<string, string> = {
  suivi: "nav.progress",
  cards: "nav.cards",
  news: "nav.news",
  store: "nav.store",
  chat: "chat.title",
  profile: "profile.title",
};

function HeaderButton({ icon, label, onPress, dot }: { icon: AqaIconName; label: string; onPress: () => void; dot?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={styles.headerButton}>
      <Ionicons name={icon} size={AqaTokens.icon.lg} color={aqaColors.text} />
      {dot ? <View style={styles.headerDot} /> : null}
    </Pressable>
  );
}

/** The screen's title, then Messages and Profile, which have no tab. */
function AppTopBar() {
  const { t, hasUnreadChat } = useMemberStore();
  const router = useRouter();
  const segments: string[] = useSegments();
  return (
    <View style={styles.topBar}>
      <Txt v="screen" accessibilityRole="header" numberOfLines={1} style={{ flex: 1 }}>
        {t(TITLES[segments[1] ?? ""] ?? "home.title")}
      </Txt>
      <HeaderButton
        icon="chatbubbles-outline"
        label={hasUnreadChat ? `${t("nav.chat")}, ${t("chat.unread")}` : t("nav.chat")}
        onPress={() => router.navigate("/chat")}
        dot={hasUnreadChat}
      />
      <HeaderButton icon="person-circle-outline" label={t("nav.profile")} onPress={() => router.navigate("/profile")} />
    </View>
  );
}

export default function TabsLayout() {
  const { t, isRtl, hasUnreadNews, yells } = useMemberStore();
  const router = useRouter();
  const reduceMotion = useReduceMotion();
  // react-native-safe-area-context handles notch, status bar and gesture bar on iOS and Android.
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <AppTopBar />
      <YellBanner
        yells={yells}
        onReply={async (yell) => {
          const threadId = await memberApiClient.replyToYell(yell.id);
          router.push(`/chat/${threadId}`);
        }}
      />
      <View style={{ flex: 1 }}>
        <Tabs
          screenOptions={{
            headerShown: false,
            animation: reduceMotion ? "none" : "shift",
            sceneStyle: { backgroundColor: aqaColors.background },
            tabBarStyle: {
              backgroundColor: aqaColors.shell,
              borderTopColor: aqaColors.borderSubtle,
              borderTopWidth: 1,
              height: TAB_BAR_HEIGHT + insets.bottom,
              paddingBottom: Math.max(insets.bottom, 6),
              paddingTop: 0,
            },
            tabBarActiveTintColor: aqaColors.accent,
            tabBarInactiveTintColor: aqaColors.textLight,
            tabBarLabelStyle: aqaType("label", isRtl),
            tabBarItemStyle: { paddingHorizontal: 0 },
            tabBarAllowFontScaling: true,
          }}
        >
          <Tabs.Screen
            name="index"
            options={{
              title: t("nav.home"),
              tabBarIcon: tabIcon("home-outline", "home"),
            }}
          />
          <Tabs.Screen
            name="suivi"
            options={{
              title: t("nav.progress"),
              tabBarIcon: tabIcon("trending-up-outline", "trending-up"),
            }}
          />
          <Tabs.Screen
            name="cards"
            options={{
              title: t("nav.cards"),
              tabBarIcon: tabIcon("card-outline", "card"),
            }}
          />
          <Tabs.Screen
            name="news"
            options={{
              title: t("nav.news"),
              tabBarIcon: tabIcon("images-outline", "images"),
              // A small dot, never a number: one post or ten, the tab only says "something new".
              tabBarBadge: hasUnreadNews ? "" : undefined,
              tabBarBadgeStyle: styles.newsDot,
              tabBarAccessibilityLabel: hasUnreadNews ? `${t("nav.news")}, ${t("news.unread")}` : t("nav.news"),
            }}
          />
          <Tabs.Screen
            name="store"
            options={{
              title: t("nav.store"),
              tabBarIcon: tabIcon("bag-handle-outline", "bag-handle"),
            }}
          />
          {/* Opened from the header. Never `href: null`: this expo-router sends such a page back to Home. */}
          <Tabs.Screen name="chat" options={{ tabBarItemStyle: { display: "none" } }} />
          <Tabs.Screen name="profile" options={{ tabBarItemStyle: { display: "none" } }} />
        </Tabs>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: aqaColors.shell,
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: AqaTokens.spacing.md,
    paddingVertical: 8,
  },
  headerButton: {
    width: AqaTokens.touch.min,
    height: AqaTokens.touch.min,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 8,
    backgroundColor: aqaColors.surfaceControl,
  },
  headerDot: {
    position: "absolute",
    top: 7,
    end: 7,
    width: 11,
    height: 11,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: aqaColors.surfaceControl,
    backgroundColor: aqaColors.accent,
  },
  tabIconWrap: {
    alignItems: "center",
    justifyContent: "center",
    paddingTop: 8,
  },
  tabIndicator: {
    position: "absolute",
    top: 0,
    width: 32,
    height: 3,
    backgroundColor: aqaColors.accent,
  },
  newsDot: {
    minWidth: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: aqaColors.accent,
    top: 8,
  },
});
