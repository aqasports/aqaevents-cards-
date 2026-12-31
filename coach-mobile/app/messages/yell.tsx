import React, { useEffect, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { coachApiClient, CoachApiError } from "../../src/api/client";
import {
  AqaBottomBar,
  AqaButton,
  AqaChips,
  AqaField,
  AqaIconButton,
  AqaNotice,
  AqaRow,
  AqaScreen,
  AqaScreenHeader,
  AqaSection,
  Txt,
} from "../../src/components/AqaUi";
import { YellBlast } from "../../src/components/YellBlast";
import { YELL_MAX, YELL_PER_DAY, type Yell, type YellAudience } from "../../src/contract/feed-contract";
import { formatChatStamp } from "../../src/i18n/format";
import { ask, toast } from "../../src/social";
import { useCoachStore } from "../../src/state/CoachStore";
import { AqaTokens as T, aqaColors as C } from "../../src/theme/tokens";

const AUDIENCES: YellAudience[] = ["all", "coaches", "families"];

/** One short message to everyone at once, shown at the top of the apps. */
export default function YellScreen() {
  const { bootstrap, t, loadYells, setYells } = useCoachStore();
  const [audience, setAudience] = useState<YellAudience | "">("");
  const [body, setBody] = useState("");
  const [attempted, setAttempted] = useState(false);
  const [sending, setSending] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [shouted, setShouted] = useState<Yell | null>(null);

  useEffect(() => {
    // The list from the last refresh stays when there is no network.
    void loadYells().catch(() => {});
  }, [loadYells]);

  const left = bootstrap?.yellsLeft ?? 0;
  const mine = (bootstrap?.yells ?? []).filter((y) => y.mine);
  const text = body.trim();

  const failure = (err: unknown, fallback: string) =>
    err instanceof CoachApiError
      ? err.isNetworkError
        ? t("messages.offline")
        : err.code === "DAILY_LIMIT"
          ? t("yell.none_left")
          : err.status === 429
            ? t("messages.rate_limited")
            : fallback
      : fallback;

  const send = async () => {
    setAttempted(true);
    if (!audience || !text || sending) return;
    const yes = await ask({
      title: t("yell.confirm_title", { audience: t(`yell.to_${audience}`) }),
      body: text,
      confirm: t("yell.send"),
    });
    if (!yes) return;
    setSending(true);
    setError(null);
    try {
      const yell = await coachApiClient.sendYell({ audience, body: text });
      setYells((yells) => [yell, ...yells.filter((y) => y.id !== yell.id)], Math.max(0, left - 1));
      setBody("");
      setAttempted(false);
      setShouted(yell);
    } catch (err) {
      setError(failure(err, t("yell.error")));
    } finally {
      setSending(false);
    }
  };

  const remove = async (yell: Yell) => {
    const yes = await ask({ title: t("yell.remove_title"), body: yell.body, confirm: t("posts.remove"), danger: true });
    if (!yes) return;
    setRemoving(yell.id);
    try {
      await coachApiClient.removeYell(yell.id);
      setYells((yells) => yells.filter((y) => y.id !== yell.id));
    } catch (err) {
      toast(failure(err, t("yell.remove_error")), "bad");
    } finally {
      setRemoving(null);
    }
  };

  return (
    <AqaScreen>
      <AqaScreenHeader title={t("yell.title")} subtitle={t("yell.left", { count: left, max: YELL_PER_DAY })} />
      <ScrollView style={styles.flex} contentContainerStyle={{ paddingBottom: T.spacing.lg }} keyboardShouldPersistTaps="handled">
        <AqaSection title={t("yell.to")}>
          <AqaChips
            wrap
            label={t("yell.to")}
            options={AUDIENCES.map((key) => ({ key, label: t(`yell.to_${key}`) }))}
            value={audience}
            onChange={(key) => setAudience(key as YellAudience)}
          />
          {attempted && !audience ? <Txt color={C.danger}>{t("yell.choose_audience")}</Txt> : null}
        </AqaSection>
        <AqaSection title={t("yell.message")}>
          <AqaField
            label={t("yell.field", { count: YELL_MAX - body.length })}
            value={body}
            onChangeText={setBody}
            maxLength={YELL_MAX}
            multiline
            editable={!sending}
            error={attempted && !text ? t("yell.write_something") : null}
          />
          <Txt v="meta" color={C.textMuted}>
            {t("yell.hint")}
          </Txt>
        </AqaSection>
        {mine.length > 0 ? (
          <>
            <AqaSection title={t("yell.mine")} />
            {mine.map((yell) => (
              <AqaRow key={yell.id}>
                <View style={styles.flex}>
                  <Txt>{yell.body}</Txt>
                  <Txt v="meta" color={C.textMuted}>
                    {t(`yell.to_${yell.audience}`)} · {formatChatStamp(yell.createdAt)}
                  </Txt>
                </View>
                <AqaIconButton
                  icon="trash-outline"
                  color={C.textMuted}
                  label={`${t("posts.remove")}: ${yell.body}`}
                  busy={removing === yell.id}
                  onPress={() => void remove(yell)}
                />
              </AqaRow>
            ))}
          </>
        ) : null}
      </ScrollView>
      {left === 0 ? <AqaNotice icon="time-outline" tone="warning" text={t("yell.none_left")} /> : null}
      {error ? <AqaNotice icon="alert-circle" tone="danger" text={error} /> : null}
      <AqaBottomBar>
        <AqaButton
          label={t("yell.send")}
          icon="megaphone"
          loading={sending}
          disabled={left === 0 || sending}
          onPress={() => void send()}
          style={styles.flex}
        />
      </AqaBottomBar>
      {shouted ? (
        <YellBlast
          key={shouted.id}
          body={shouted.body}
          audience={t(`yell.to_${shouted.audience}`)}
          onDone={() => setShouted(null)}
        />
      ) : null}
    </AqaScreen>
  );
}

const styles = StyleSheet.create({ flex: { flex: 1 } });
