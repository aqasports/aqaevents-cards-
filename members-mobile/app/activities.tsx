import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Image, StyleSheet, View } from "react-native";
import {
  AqaAmbientBackground,
  AqaEmptyState,
  AqaErrorBanner,
  AqaIslandButton,
  AqaScreenHeader,
  Txt,
} from "../src/components/AqaUi";
import { SwimmerPicker } from "../src/components/SwimmerScreen";
import { MemberApiError, memberApiClient, resolveMediaUrl } from "../src/api/client";
import { AQA_IMAGES } from "../src/assets/badges";
import type { MemberActivity, MemberSwimmerSummary } from "../src/contract";
import { ask as askFirst } from "../src/social";
import { useMemberStore } from "../src/state/MemberStore";
import { AqaTokens, aqaColors } from "../src/theme/tokens";

const errorCode = (err: unknown) => (err instanceof MemberApiError ? err.code : "SERVER_ERROR");

function ActivityCard({
  activity,
  swimmer,
  onSent,
}: {
  activity: MemberActivity;
  swimmer: MemberSwimmerSummary | null;
  onSent: (activityId: string, swimmerId: string) => void;
}) {
  const { t, isRtl } = useMemberStore();
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Pictures come from many websites: one that is gone shows the sea instead.
  const [broken, setBroken] = useState(false);
  const facts = [activity.duration, activity.places].filter(Boolean).join(isRtl ? "، " : ", ");

  const send = async () => {
    if (!swimmer) return;
    setSending(true);
    setError(null);
    try {
      const yes = await askFirst({
        title: t("common.send_question"),
        body: `${activity.name}\n${swimmer.fullName}`,
        confirm: t("chat.send"),
      });
      if (!yes) return;
      await memberApiClient.sendActivityInterest(activity.id, swimmer.id);
      onSent(activity.id, swimmer.id);
    } catch (err) {
      setError(t(`errors.${errorCode(err)}`));
    } finally {
      setSending(false);
    }
  };

  return (
    <View style={styles.card}>
      <Image
        source={activity.imageUrl && !broken ? { uri: resolveMediaUrl(activity.imageUrl) } : AQA_IMAGES.oceanBg}
        onError={() => setBroken(true)}
        style={styles.image}
        resizeMode="cover"
        accessible={false}
      />
      <View style={styles.text}>
        <Txt v="heading">{activity.name}</Txt>
        {facts ? <Txt v="meta">{facts}</Txt> : null}
        {activity.description ? <Txt color={aqaColors.textMuted}>{activity.description}</Txt> : null}
        {error ? <AqaErrorBanner message={error} /> : null}
        {!swimmer ? null : activity.interestedSwimmerIds.includes(swimmer.id) ? (
          <Txt v="strong" color={aqaColors.success} accessibilityLiveRegion="polite" style={{ marginTop: 8 }}>
            {t("activities.sent")}
          </Txt>
        ) : (
          <AqaIslandButton
            label={t("activities.interested")}
            accessibilityLabel={`${t("activities.interested")}, ${activity.name}, ${swimmer.fullName}`}
            loading={sending}
            onPress={() => void send()}
            style={{ marginTop: 8 }}
          />
        )}
      </View>
    </View>
  );
}

/** Sea activities the club offers. A family says it is interested and staff call back. Loads when opened. */
export default function ActivitiesScreen() {
  const { t, activeSwimmer } = useMemberStore();
  const [activities, setActivities] = useState<MemberActivity[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      setActivities(await memberApiClient.getActivities());
    } catch (err) {
      setError(errorCode(err));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const markSent = (activityId: string, swimmerId: string) =>
    setActivities(
      (prev) =>
        prev?.map((a) =>
          a.id === activityId ? { ...a, interestedSwimmerIds: [...a.interestedSwimmerIds, swimmerId] } : a
        ) ?? null
    );

  return (
    <AqaAmbientBackground>
      <AqaScreenHeader title={t("activities.title")} />
      <FlatList
        data={activities ?? []}
        keyExtractor={(a) => a.id}
        renderItem={({ item }) => (
          // The key keeps one swimmer's error or spinner off the other's.
          <ActivityCard key={activeSwimmer?.id} activity={item} swimmer={activeSwimmer} onSent={markSent} />
        )}
        contentContainerStyle={styles.content}
        ListHeaderComponent={
          <View style={{ gap: 12 }}>
            <Txt color={aqaColors.textMuted}>{t("activities.intro")}</Txt>
            <SwimmerPicker />
            {activeSwimmer ? <Txt v="strong">{t("activities.for", { name: activeSwimmer.fullName })}</Txt> : null}
          </View>
        }
        ListEmptyComponent={
          activities ? (
            <AqaEmptyState icon="boat-outline" title={t("activities.empty_title")} body={t("activities.empty_body")} />
          ) : error ? (
            <View style={{ gap: 12 }}>
              <AqaErrorBanner message={t(`errors.${error}`)} />
              <AqaIslandButton label={t("common.retry")} icon="refresh" secondary onPress={() => void load()} />
            </View>
          ) : (
            <View style={styles.loading} accessible accessibilityLabel={t("common.loading")}>
              <ActivityIndicator size="large" color={aqaColors.primary} />
            </View>
          )
        }
      />
    </AqaAmbientBackground>
  );
}

const styles = StyleSheet.create({
  content: { padding: AqaTokens.spacing.md, paddingBottom: AqaTokens.spacing.xl, gap: AqaTokens.spacing.md },
  loading: { paddingVertical: AqaTokens.spacing.xl, alignItems: "center" },
  card: { borderRadius: 8, overflow: "hidden", backgroundColor: aqaColors.surface },
  image: { width: "100%", aspectRatio: 16 / 9, backgroundColor: aqaColors.surfaceControl },
  text: { padding: 16, gap: 4 },
});
