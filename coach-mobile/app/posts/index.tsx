import React from "react";
import { useRouter } from "expo-router";
import { AqaBottomBar, AqaButton, AqaScreen, AqaScreenHeader } from "../../src/components/AqaUi";
import { FeedView } from "../../src/social";
import { useCoachStore } from "../../src/state/CoachStore";

/** The coach's own posts, to look back at or remove. */
export default function MyPostsScreen() {
  const router = useRouter();
  const { t } = useCoachStore();
  return (
    <AqaScreen>
      <AqaScreenHeader title={t("posts.title")} />
      <FeedView list="mine" emptyText={t("posts.empty")} />
      <AqaBottomBar>
        <AqaButton label={t("posts.new")} icon="create-outline" onPress={() => router.push("/posts/new")} style={{ flex: 1 }} />
      </AqaBottomBar>
    </AqaScreen>
  );
}
