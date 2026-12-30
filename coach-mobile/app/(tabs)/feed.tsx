import React, { useCallback } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { AqaIconButton, AqaScreen, Txt } from "../../src/components/AqaUi";
import { AqaTabHeader } from "../../src/components/TabHeader";
import { Avatar, FeedView } from "../../src/social";
import { useCoachStore } from "../../src/state/CoachStore";
import { AqaTokens as T, aqaColors as C } from "../../src/theme/tokens";

/** The AQA feed: the same posts as in the members app. Assistants read, like and comment. */
export default function FeedScreen() {
  const router = useRouter();
  const { user, t } = useCoachStore();
  const write = useCallback(() => router.push("/posts/new"), [router]);

  return (
    <AqaScreen>
      <AqaTabHeader title={t("feed.title")} />
      <FeedView
        header={
          user && !user.isAssistant ? (
            <View style={styles.compose}>
              <Avatar name={user.name} photoUrl={user.photoUrl} />
              <Pressable
                onPress={write}
                accessibilityRole="button"
                android_ripple={{ color: C.rippleLight }}
                style={({ pressed }) => [styles.prompt, pressed && { opacity: 0.7 }]}
              >
                <Txt color={C.textMuted}>{t("feed.prompt")}</Txt>
              </Pressable>
              <AqaIconButton
                icon="images-outline"
                color={C.primary}
                label={t("feed.add_media")}
                onPress={() => router.push("/posts/new?pick=1")}
              />
            </View>
          ) : undefined
        }
      />
    </AqaScreen>
  );
}

const styles = StyleSheet.create({
  compose: {
    flexDirection: "row",
    alignItems: "center",
    gap: T.spacing.xs,
    paddingStart: T.spacing.md,
    paddingEnd: T.spacing.xs,
    paddingBottom: T.spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
  },
  prompt: {
    flex: 1,
    minHeight: T.touch.min,
    justifyContent: "center",
    paddingHorizontal: T.spacing.md,
    borderRadius: T.radii.pill,
    borderWidth: 1,
    borderColor: C.borderStrong,
    backgroundColor: C.surface,
  },
});
