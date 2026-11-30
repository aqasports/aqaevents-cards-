import React from "react";
import { StyleSheet, Text, View, type ColorValue } from "react-native";
import { Tabs } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { AqaLogoMark, LanguageSwitcherPill, type AqaIconName } from "../../src/components/AqaUi";
import { useMemberStore } from "../../src/state/MemberStore";
import { AqaTokens, aqaColors, aqaFonts } from "../../src/theme/tokens";

const TAB_BAR_HEIGHT = 60;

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

function AppTopBar() {
  const { t, activeSwimmer } = useMemberStore();
  return (
    <View style={styles.topBar}>
      <AqaLogoMark height={30} />
      <View style={{ flex: 1 }}>
        <Text style={styles.topBarTitle} accessibilityRole="header" numberOfLines={1}>
          {t("app.title")}
        </Text>
        <Text style={styles.topBarSubtitle} numberOfLines={1}>
          {activeSwimmer
            ? t("account.viewing", { name: activeSwimmer.firstName || activeSwimmer.fullName })
            : t("app.subtitle")}
        </Text>
      </View>
      <LanguageSwitcherPill compact />
    </View>
  );
}

export default function TabsLayout() {
  const { t, hasUnreadNews, hasUnreadChat } = useMemberStore();
  // react-native-safe-area-context handles notch, status bar and gesture bar on iOS and Android.
  const insets = useSafeAreaInsets();

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <AppTopBar />
      <View style={{ flex: 1 }}>
        <Tabs
          screenOptions={{
            headerShown: false,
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
            tabBarLabelStyle: styles.tabLabel,
            tabBarItemStyle: { paddingHorizontal: 0 },
            tabBarAllowFontScaling: true,
          }}
        >
          <Tabs.Screen
            name="index"
            options={{
              title: t("nav.progress"),
              tabBarIcon: tabIcon("trending-up-outline", "trending-up"),
            }}
          />
          <Tabs.Screen
            name="news"
            options={{
              title: t("nav.news"),
              tabBarIcon: tabIcon("newspaper-outline", "newspaper"),
              // A small dot, never a number: one post or ten, the tab only says "something new".
              tabBarBadge: hasUnreadNews ? "" : undefined,
              tabBarBadgeStyle: styles.newsDot,
              tabBarAccessibilityLabel: hasUnreadNews ? `${t("nav.news")}, ${t("news.unread")}` : t("nav.news"),
            }}
          />
          <Tabs.Screen
            name="chat"
            options={{
              title: t("nav.chat"),
              tabBarIcon: tabIcon("chatbubbles-outline", "chatbubbles"),
              tabBarBadge: hasUnreadChat ? "" : undefined,
              tabBarBadgeStyle: styles.newsDot,
              tabBarAccessibilityLabel: hasUnreadChat ? `${t("nav.chat")}, ${t("chat.unread")}` : t("nav.chat"),
            }}
          />
          <Tabs.Screen
            name="store"
            options={{
              title: t("nav.store"),
              tabBarIcon: tabIcon("bag-handle-outline", "bag-handle"),
            }}
          />
          <Tabs.Screen
            name="profile"
            options={{
              title: t("nav.profile"),
              tabBarIcon: tabIcon("person-circle-outline", "person-circle"),
            }}
          />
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
    gap: 10,
    backgroundColor: aqaColors.shell,
    borderBottomWidth: 1,
    borderBottomColor: aqaColors.borderSubtle,
    paddingHorizontal: AqaTokens.spacing.md,
    paddingVertical: 10,
    minHeight: AqaTokens.touch.min + 12,
  },
  topBarTitle: {
    color: aqaColors.textPrimary,
    fontFamily: aqaFonts.displayHeavy,
    fontSize: AqaTokens.fontSize.title + 2,
    letterSpacing: AqaTokens.letterSpacing.title,
    textTransform: "uppercase",
  },
  topBarSubtitle: {
    color: aqaColors.textMuted,
    fontFamily: aqaFonts.body,
    fontSize: AqaTokens.fontSize.caption,
    marginTop: 1,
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
  tabLabel: {
    fontFamily: aqaFonts.display,
    fontSize: AqaTokens.fontSize.caption,
    // No tracking: "PROGRESSION" must fit one fifth of a 360dp screen.
    letterSpacing: 0,
    textTransform: "uppercase",
  },
  newsDot: {
    minWidth: 9,
    height: 9,
    borderRadius: 5,
    backgroundColor: aqaColors.accent,
    top: 8,
  },
});
