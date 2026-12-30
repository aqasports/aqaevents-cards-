import React, { useMemo, useState } from "react";
import { ActivityIndicator, FlatList, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { coachApiClient, CoachApiError } from "../../src/api/client";
import { AqaEmpty, AqaRow, AqaScreen, AqaScreenHeader, AqaSearch, ForwardIcon, Txt } from "../../src/components/AqaUi";
import { ThreadPicture } from "../../src/components/ThreadLook";
import type { ChatThreadSummary, CoachChatOpenRequest } from "../../src/contract";
import { toast } from "../../src/social";
import { useCoachStore } from "../../src/state/CoachStore";
import { aqaColors as C } from "../../src/theme/tokens";

interface Contact {
  key: string;
  kind: ChatThreadSummary["kind"];
  name: string;
  sub?: string;
  photoUrl?: string | null;
  open: CoachChatOpenRequest;
}

const plain = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** Who to write to: all coaches, one coach, a group, or a swimmer's family. */
export default function NewMessageScreen() {
  const router = useRouter();
  const { user, bootstrap, shown, t, loadChatThreads } = useCoachStore();
  const [query, setQuery] = useState("");
  const [opening, setOpening] = useState<string | null>(null);

  const contacts = useMemo<Contact[]>(
    () => [
      { key: "coaches", kind: "coaches", name: t("messages.room_coaches"), sub: t("messages.room_coaches_sub"), open: { room: "coaches" } },
      ...(bootstrap?.allCoaches ?? [])
        .filter((c) => c.id !== user?.coachId)
        .map((c) => ({ key: `c-${c.id}`, kind: "coach_direct" as const, name: c.name, sub: t("messages.kind_coach"), photoUrl: c.photoUrl, open: { coachId: c.id } })),
      ...shown.groups.map((g) => ({ key: `g-${g.id}`, kind: "group" as const, name: g.name, sub: t("messages.kind_group"), open: { groupId: g.id } })),
      ...shown.swimmers.map((s) => ({ key: `s-${s.id}`, kind: "direct" as const, name: s.fullName, sub: t("messages.family_of"), open: { swimmerId: s.id } })),
    ],
    [bootstrap?.allCoaches, shown, t, user?.coachId]
  );
  const wanted = plain(query.trim());
  const found = wanted ? contacts.filter((c) => plain(c.name).includes(wanted)) : contacts;

  const open = async (contact: Contact) => {
    if (opening) return;
    setOpening(contact.key);
    try {
      const threadId = await coachApiClient.openChatThread(contact.open);
      void loadChatThreads(true);
      router.replace(`/messages/${threadId}`);
    } catch (err) {
      setOpening(null);
      toast(err instanceof CoachApiError && err.isNetworkError ? t("messages.offline") : t("messages.open_error"), "bad");
    }
  };

  return (
    <AqaScreen>
      <AqaScreenHeader title={t("messages.new")} />
      <AqaSearch value={query} onChange={setQuery} placeholder={t("messages.search")} />
      <FlatList
        data={found}
        keyExtractor={(c) => c.key}
        extraData={opening}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => (
          <AqaRow onPress={() => void open(item)} accessibilityLabel={[item.name, item.sub].filter(Boolean).join(", ")}>
            <ThreadPicture kind={item.kind} title={item.name} photoUrl={item.photoUrl} />
            <View style={styles.flex}>
              <Txt v="name">{item.name}</Txt>
              <Txt v="meta" color={C.textMuted}>
                {item.sub}
              </Txt>
            </View>
            {opening === item.key ? <ActivityIndicator size="small" color={C.primary} /> : <ForwardIcon />}
          </AqaRow>
        )}
        ListEmptyComponent={<AqaEmpty icon="search-outline" text={t("messages.search_empty")} />}
      />
    </AqaScreen>
  );
}

const styles = StyleSheet.create({ flex: { flex: 1 } });
