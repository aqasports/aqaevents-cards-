import React from "react";
import { StyleSheet, View } from "react-native";
import type { ChatThreadSummary } from "../contract";
import { Avatar } from "../social";
import { aqaColors as C } from "../theme/tokens";
import { Icon } from "./AqaUi";

type Kind = ChatThreadSummary["kind"];

/** The room of all coaches has no name on the server: the app writes it in the coach's language. */
export function threadTitle(thread: { kind: Kind; title: string }, t: (key: string) => string): string {
  return thread.kind === "coaches" ? t("messages.room_coaches") : thread.title;
}

export const threadKindKey = (kind: Kind) =>
  ({ group: "messages.kind_group", direct: "messages.kind_family", coach_direct: "messages.kind_coach", coaches: "messages.kind_coaches" })[kind];

/** The other coach's photo or first letter; an icon for groups, the coaches' room and families. */
export function ThreadPicture({ kind, title, photoUrl, on = false }: { kind: Kind; title: string; photoUrl?: string | null; on?: boolean }) {
  if (kind === "coach_direct") return <Avatar name={title} photoUrl={photoUrl} size={44} />;
  return (
    <View style={styles.icon} importantForAccessibility="no-hide-descendants">
      <Icon name={kind === "group" ? "people" : kind === "coaches" ? "chatbubbles" : "person"} color={on ? C.primary : C.textMuted} />
    </View>
  );
}

const styles = StyleSheet.create({
  icon: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: C.surfaceControl },
});
