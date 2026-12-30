import React, { useCallback, useEffect } from "react";
import { useIsFocused } from "expo-router";
import { AqaAmbientBackground } from "../../src/components/AqaUi";
import { FeedView, useFeed } from "../../src/social";
import { useMemberStore } from "../../src/state/MemberStore";

/** The AQA feed: posts of AQA and all coaches, the same for every family. */
export default function NewsScreen() {
  const { markNewsSeen } = useMemberStore();
  const focused = useIsFocused();
  const { posts, lists } = useFeed();
  const newest = (lists.all.ids ?? []).reduce((max, id) => {
    const at = posts[id]?.publishedAt ?? "";
    return at > max ? at : max;
  }, "");

  // On screen: what is there is seen, which clears the dot of the tab.
  const seen = useCallback(() => markNewsSeen(newest), [markNewsSeen, newest]);
  useEffect(() => {
    if (focused) seen();
  }, [focused, seen]);

  return (
    <AqaAmbientBackground>
      <FeedView />
    </AqaAmbientBackground>
  );
}
