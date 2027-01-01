import React from "react";
import type { ColorValue } from "react-native";
import { Tabs } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { AqaIconName } from "../../src/components/AqaUi";
import { useCoachStore } from "../../src/state/CoachStore";
import { AqaTokens, aqaColors, aqaType } from "../../src/theme/tokens";

const TAB_BAR_HEIGHT = 60;

/** Outline icon when inactive, filled when active: one icon family, one style per state. */
function tabIcon(outline: AqaIconName, filled: AqaIconName) {
  function TabIcon({ focused, color }: { focused: boolean; color: ColorValue }) {
    return (
      <Ionicons
        name={focused ? filled : outline}
        size={AqaTokens.icon.lg}
        // The tab navigator passes the active/inactive tint colours set below, which are strings.
        color={color as string}
      />
    );
  }
  return TabIcon;
}

export default function TabsLayout() {
  const { t, bootstrap, isRtl } = useCoachStore();
  const insets = useSafeAreaInsets();
  const pendingCount = (bootstrap?.pendingRequests ?? []).length;

  return (
    <Tabs
      screenOptions={{
        // Each tab draws its own AqaTabHeader.
        headerShown: false,
        sceneStyle: { backgroundColor: aqaColors.background },
        tabBarHideOnKeyboard: true,
        tabBarStyle: {
          backgroundColor: aqaColors.background,
          borderTopColor: aqaColors.border,
          borderTopWidth: 1,
          height: TAB_BAR_HEIGHT + Math.max(insets.bottom, 8),
          paddingBottom: Math.max(insets.bottom, 8),
          paddingTop: 4,
        },
        tabBarActiveTintColor: aqaColors.primary,
        tabBarInactiveTintColor: aqaColors.textMuted,
        tabBarLabelStyle: aqaType("tiny", isRtl),
        tabBarAllowFontScaling: true,
      }}
    >
      <Tabs.Screen name="index" options={{ title: t("nav.today"), tabBarIcon: tabIcon("calendar-outline", "calendar") }} />
      <Tabs.Screen name="feed" options={{ title: t("nav.feed"), tabBarIcon: tabIcon("images-outline", "images") }} />
      <Tabs.Screen name="groups" options={{ title: t("nav.groups"), tabBarIcon: tabIcon("people-outline", "people") }} />
      <Tabs.Screen name="suivi-tech" options={{ title: t("nav.suivi"), tabBarIcon: tabIcon("stats-chart-outline", "stats-chart") }} />
      <Tabs.Screen
        name="replacements"
        options={{
          title: t("nav.replacements"),
          tabBarIcon: tabIcon("swap-horizontal-outline", "swap-horizontal"),
          tabBarBadge: pendingCount > 0 ? pendingCount : undefined,
          tabBarAccessibilityLabel:
            pendingCount > 0
              ? `${t("nav.replacements")}, ${t("header.pending_requests", { count: pendingCount })}`
              : t("nav.replacements"),
          tabBarBadgeStyle: { backgroundColor: aqaColors.warning, color: aqaColors.onPrimary, ...aqaType("tiny", false) },
        }}
      />
      <Tabs.Screen name="profile" options={{ title: t("nav.profile"), tabBarIcon: tabIcon("person-circle-outline", "person-circle") }} />
    </Tabs>
  );
}
