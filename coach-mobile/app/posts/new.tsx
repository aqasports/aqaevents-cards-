import React, { useState } from "react";
import { Alert, ScrollView, StyleSheet } from "react-native";
import { useRouter } from "expo-router";
import { coachApiClient, CoachApiError } from "../../src/api/client";
import {
  AqaBottomBar,
  AqaButton,
  AqaChips,
  AqaField,
  AqaNotice,
  AqaScreen,
  AqaScreenHeader,
  AqaSection,
} from "../../src/components/AqaUi";
import { useCoachStore } from "../../src/state/CoachStore";
import { AqaTokens } from "../../src/theme/tokens";

const EVERYONE = "ALL";

/** Plain text post for one group, or for every family (head coach only). Published at once. */
export default function NewPostScreen() {
  const router = useRouter();
  const { bootstrap, user, t } = useCoachStore();
  const options = [
    ...(user?.isHeadCoach ? [{ key: EVERYONE, label: t("posts.everyone") }] : []),
    ...(bootstrap?.groups ?? []).map((g) => ({ key: g.id, label: g.name })),
  ];
  const [audience, setAudience] = useState(options.length === 1 ? options[0].key : "");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [attempted, setAttempted] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const valid = Boolean(audience && title.trim() && body.trim());

  const publish = async () => {
    setSending(true);
    setError(null);
    try {
      await coachApiClient.publishPost({
        title: title.trim(),
        body: body.trim(),
        groupId: audience === EVERYONE ? null : audience,
      });
      router.back();
    } catch (err) {
      setError(
        err instanceof CoachApiError && err.status === 429 ? t("posts.rate_limited") : t("posts.publish_error")
      );
    } finally {
      setSending(false);
    }
  };

  const confirm = () => {
    setAttempted(true);
    if (!valid || sending) return;
    const name = options.find((o) => o.key === audience)?.label ?? "";
    Alert.alert(t("posts.publish_title"), t("posts.publish_body", { audience: name }), [
      { text: t("common.cancel"), style: "cancel" },
      { text: t("posts.publish"), onPress: () => void publish() },
    ]);
  };

  return (
    <AqaScreen>
      <AqaScreenHeader title={t("posts.new")} />
      <ScrollView
        style={styles.flex}
        contentContainerStyle={{ paddingBottom: AqaTokens.spacing.lg }}
        keyboardShouldPersistTaps="handled"
      >
        <AqaSection title={t("posts.for")}>
          <AqaChips wrap label={t("posts.for")} options={options} value={audience} onChange={setAudience} />
        </AqaSection>
        <AqaSection title={t("posts.content")}>
          <AqaField label={t("posts.field_title")} value={title} onChangeText={setTitle} maxLength={120} editable={!sending} />
          <AqaField
            label={t("posts.field_body")}
            value={body}
            onChangeText={setBody}
            maxLength={4000}
            multiline
            editable={!sending}
          />
        </AqaSection>
      </ScrollView>
      {attempted && !valid ? <AqaNotice icon="alert-circle" tone="danger" text={t("posts.missing")} /> : null}
      {error ? <AqaNotice icon="alert-circle" tone="danger" text={error} /> : null}
      <AqaBottomBar>
        <AqaButton label={t("posts.publish")} loading={sending} onPress={confirm} style={styles.flex} />
      </AqaBottomBar>
    </AqaScreen>
  );
}

const styles = StyleSheet.create({ flex: { flex: 1 } });
