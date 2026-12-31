import React, { useRef, useState } from "react";
import { Image, ImageBackground, Pressable, StyleSheet, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { AqaErrorBanner, AqaIslandButton, Txt } from "../../src/components/AqaUi";
import { GroupFinder, useGroups } from "../../src/components/GroupFinder";
import { MoneyCard } from "../../src/components/Money";
import { Rise } from "../../src/components/motion";
import { QrModal } from "../../src/components/QrModal";
import { SwimmerScreen } from "../../src/components/SwimmerScreen";
import { MemberApiError, memberApiClient, newMutationId } from "../../src/api/client";
import {
  AQA_IMAGES,
  AQA_OFFICIAL_BADGES,
  getBadgeImageSource,
  getBadgeLabel,
  getBadgeTint,
} from "../../src/assets/badges";
import { swimCardArt, tierName } from "../../src/assets/cards";
import type { MemberProgressResponse, MemberSession } from "../../src/contract";
import { formatLongDate } from "../../src/i18n/format";
import { ask as askFirst, useFeed } from "../../src/social";
import { useMemberStore } from "../../src/state/MemberStore";
import { moneyState } from "../../src/state/money";
import { absenceKey, daysUntil, nextSession } from "../../src/state/sessions";
import { aqaColors } from "../../src/theme/tokens";

function Chevron() {
  const { isRtl } = useMemberStore();
  return (
    <Ionicons
      name={isRtl ? "chevron-back" : "chevron-forward"}
      size={20}
      color={aqaColors.textMuted}
      accessible={false}
    />
  );
}

/** Tells the coach, by a chat message, that the swimmer will miss this session (or will come after all). */
function AbsenceButton({
  progress,
  session,
  coachId,
  onError,
}: {
  progress: MemberProgressResponse;
  session: MemberSession;
  coachId: string;
  onError: (message: string | null) => void;
}) {
  const { t, locale, absences, setAbsence } = useMemberStore();
  const [sending, setSending] = useState(false);
  // Kept only while a send has failed, so trying again never posts the message twice.
  const retryRef = useRef<{ body: string; id: string } | null>(null);
  const swimmerId = progress.swimmer.id;
  const key = absenceKey(swimmerId, session);
  const absent = absences.includes(key);

  const send = async () => {
    const day = formatLongDate(t, session.date, "weekday");
    const body = t(absent ? "home.coming_message" : "home.absent_message", {
      name: progress.swimmer.fullName,
      date: locale === "fr" ? day.toLowerCase() : day,
      time: session.time,
      group: session.groupName,
    });
    setSending(true);
    onError(null);
    try {
      if (!(await askFirst({ title: t("home.tell_coach"), body, confirm: t("chat.send") }))) return;
      const id = retryRef.current?.body === body ? retryRef.current.id : newMutationId();
      retryRef.current = { body, id };
      const threadId = await memberApiClient.openChatThread({ swimmerId, coachId });
      await memberApiClient.sendChatMessage(threadId, { body, clientMutationId: id });
      retryRef.current = null;
      setAbsence(key, !absent);
    } catch (err) {
      onError(t(`errors.${err instanceof MemberApiError ? err.code : "SERVER_ERROR"}`));
    } finally {
      setSending(false);
    }
  };

  return (
    <AqaIslandButton
      label={t(absent ? "home.coming" : "home.absent")}
      secondary
      loading={sending}
      onPress={() => void send()}
      style={{ flex: 1, paddingHorizontal: 10 }}
    />
  );
}

function NextSession({ progress, onShowCard }: { progress: MemberProgressResponse; onShowCard: () => void }) {
  const { t, isRtl, absences } = useMemberStore();
  const [error, setError] = useState<string | null>(null);
  const now = new Date();
  const session = nextSession(progress.upcoming, now);

  if (!session) {
    return (
      <View style={[styles.block, { padding: 16, gap: 12 }]}>
        <Txt>{t("home.no_session")}</Txt>
        <AqaIslandButton label={t("home.show_card")} icon="qr-code-outline" onPress={onShowCard} />
      </View>
    );
  }

  const days = daysUntil(session.date, now);
  const when =
    days <= 0
      ? t("home.today")
      : days === 1
        ? t("home.tomorrow")
        : days === 2
          ? t("home.in_two_days")
          : t(days <= 10 ? "home.in_days" : "home.in_many_days", { count: days });
  const place = [
    session.groupName,
    session.location,
    session.coachName ? t("home.coach", { name: session.coachName }) : "",
  ]
    .filter(Boolean)
    .join(isRtl ? "، " : ", ");

  return (
    <View style={styles.block}>
      <ImageBackground source={AQA_IMAGES.oceanBg} style={styles.ocean} resizeMode="cover">
        <View style={styles.chips}>
          <Txt v="label" style={styles.chip}>
            {t("home.next")}
          </Txt>
          <Txt v="label" color={aqaColors.onPrimary} style={[styles.chip, { backgroundColor: aqaColors.primary }]}>
            {when}
          </Txt>
        </View>
        <View style={{ gap: 6 }}>
          <Txt v="hero">{session.time}</Txt>
          <Txt v="heading">{formatLongDate(t, session.date, "weekday")}</Txt>
          <Txt v="meta" color="#C9D3DF">
            {place}
          </Txt>
        </View>
      </ImageBackground>
      <View style={styles.buttons}>
        <AqaIslandButton label={t("home.show_card")} onPress={onShowCard} style={{ flex: 1.25, paddingHorizontal: 10 }} />
        {session.coachId ? (
          <AbsenceButton
            key={absenceKey(progress.swimmer.id, session)}
            progress={progress}
            session={session}
            coachId={session.coachId}
            onError={setError}
          />
        ) : null}
      </View>
      {error ? (
        <View style={{ paddingHorizontal: 12, paddingBottom: 12 }}>
          <AqaErrorBanner message={error} />
        </View>
      ) : absences.includes(absenceKey(progress.swimmer.id, session)) ? (
        <Txt v="meta" color={aqaColors.warning} accessibilityLiveRegion="polite" style={styles.absentNote}>
          {t("home.absent_sent")}
        </Txt>
      ) : null}
    </View>
  );
}

function PlanRow({ progress }: { progress: MemberProgressResponse }) {
  const { t } = useMemberStore();
  const router = useRouter();
  const card = progress.card;
  if (!card) return null;
  const tier = tierName(card.tier);
  const left = card.validUntil ? daysUntil(card.validUntil, new Date()) : null;
  const expired = left !== null && left < 0;
  return (
    <Pressable onPress={() => router.navigate("/cards")} accessibilityRole="button" style={styles.row}>
      <Image source={swimCardArt(card.tier).front} style={styles.cardThumb} accessible={false} />
      <View style={{ flex: 1, gap: 2 }}>
        <Txt v="name">{tier ? t("home.plan", { name: tier }) : t("cards.no_plan")}</Txt>
        {card.validUntil ? (
          <Txt v="meta" color={expired ? aqaColors.warning : aqaColors.textMuted}>
            {t(expired ? "home.expired" : "home.until", { date: formatLongDate(t, card.validUntil, "year") })}
          </Txt>
        ) : null}
      </View>
      {left !== null && !expired ? (
        <View style={{ alignItems: "center" }}>
          {left > 0 ? <Txt v="stat">{left}</Txt> : null}
          <Txt v="label" color={left > 0 ? aqaColors.textMuted : aqaColors.warning}>
            {t(left === 0 ? "home.last_day" : left === 1 ? "home.day_left" : left <= 10 ? "home.days_left_few" : "home.days_left")}
          </Txt>
        </View>
      ) : null}
    </Pressable>
  );
}

function BadgeRow({ progress }: { progress: MemberProgressResponse }) {
  const { t, locale } = useMemberStore();
  const router = useRouter();
  const badge = AQA_OFFICIAL_BADGES.find((b) => b.key === progress.badgeKey) ?? AQA_OFFICIAL_BADGES[0];
  const rate = progress.attendance.rate;
  return (
    <Pressable onPress={() => router.navigate("/suivi")} accessibilityRole="button" style={styles.row}>
      <Image
        source={getBadgeImageSource(badge.asset)}
        style={[styles.badge, getBadgeTint(badge.asset)]}
        resizeMode="contain"
        accessible={false}
      />
      <View style={{ flex: 1, gap: 2 }}>
        <Txt v="name">
          {progress.reviewCount === 0
            ? t("progress.no_review_title")
            : t("home.badge", { name: getBadgeLabel(badge, locale) })}
        </Txt>
        <Txt v="meta" color={aqaColors.textMuted}>
          {rate === null ? t("home.no_rate") : t("home.rate", { rate })}
        </Txt>
      </View>
      <Chevron />
    </Pressable>
  );
}

function LatestPost() {
  const { t, locale, latestPost } = useMemberStore();
  const { posts, lists } = useFeed();
  const router = useRouter();
  // Offline at launch: the newest post saved on the phone.
  const saved = (lists.all.ids ?? []).flatMap((id) => posts[id] ?? []).sort((a, b) => (a.publishedAt < b.publishedAt ? 1 : -1))[0];
  const post = latestPost ?? saved;
  if (!post) return null;
  const words = (locale === "ar" && post.titleAr) || post.title || (saved?.id === post.id ? saved.text : "");
  return (
    <Pressable onPress={() => router.push(`/news/${post.id}`)} accessibilityRole="button" style={styles.postRow}>
      <Ionicons name="images-outline" size={24} color={aqaColors.textMuted} accessible={false} />
      <View style={{ flex: 1, gap: 2 }}>
        <Txt v="name" numberOfLines={2}>
          {words || t("news.title")}
        </Txt>
        <Txt v="meta" color={aqaColors.textMuted}>
          {formatLongDate(t, post.publishedAt, "year")}
        </Txt>
      </View>
      <Chevron />
    </Pressable>
  );
}

function SeaRow() {
  const { t } = useMemberStore();
  const router = useRouter();
  return (
    <Pressable onPress={() => router.push("/activities")} accessibilityRole="button" style={styles.postRow}>
      <Ionicons name="boat-outline" size={24} color={aqaColors.textMuted} accessible={false} />
      <View style={{ flex: 1, gap: 2 }}>
        <Txt v="name">{t("activities.title")}</Txt>
        <Txt v="meta" color={aqaColors.textMuted}>
          {t("activities.row_hint")}
        </Txt>
      </View>
      <Chevron />
    </Pressable>
  );
}

/** Next session, card, badge and latest news of the swimmer; or the group finder without a group. */
export default function HomeScreen() {
  const { t, activeSwimmer, progress } = useMemberStore();
  const router = useRouter();
  const [showQr, setShowQr] = useState(false);

  // A server without `groupStatus` yet: having a group is enough.
  const status = progress ? progress.groupStatus ?? (progress.groups.length > 0 ? "accepted" : "none") : null;
  const needsGroup = status === "none" || status === "rejected";
  const groups = useGroups(needsGroup && activeSwimmer ? activeSwimmer.id : null);

  const ask = (toGroupId: string) => {
    const current = groups.data?.current ?? [];
    // Several groups: the family has to say which one it leaves.
    if (current.length > 1) router.push("/groups");
    else if (current.length === 1) void groups.ask({ kind: "move", fromGroupId: current[0].id, toGroupId });
    else void groups.ask({ kind: "add", toGroupId });
  };

  return (
    <SwimmerScreen onRefresh={() => void groups.load()}>
      {(p) => {
        const qr = p.card?.qrDataUrl;
        return (
          <>
            {status === "proposed" ? (
              <View style={styles.proposed}>
                <View style={{ flex: 1, gap: 2 }}>
                  <Txt v="name">{t("groups.proposed_title")}</Txt>
                  <Txt v="meta">{p.groups.map((g) => g.name).join(", ")}</Txt>
                </View>
                <AqaIslandButton label={t("home.answer")} onPress={() => router.push("/groups")} style={{ paddingHorizontal: 14 }} />
              </View>
            ) : null}

            {/* Money to pay comes first; once paid it goes under the next session. */}
            {moneyState(p) === "due" || moneyState(p) === "pending" ? <MoneyCard progress={p} /> : null}

            {needsGroup ? (
              <View style={{ gap: 14 }}>
                <ImageBackground source={AQA_IMAGES.oceanBg} style={styles.findHero} imageStyle={{ borderRadius: 8 }}>
                  <Txt v="screen" accessibilityRole="header">
                    {t("groups.find_title")}
                  </Txt>
                  <Txt color="#DDE6EC">{t("groups.find_body")}</Txt>
                </ImageBackground>
                {groups.error ? <AqaErrorBanner message={groups.error} /> : null}
                {groups.data ? (
                  <GroupFinder
                    data={groups.data}
                    busyId={groups.busyId}
                    onAsk={ask}
                    onCancel={(id) => void groups.cancel(id)}
                  />
                ) : groups.error ? (
                  <AqaIslandButton label={t("common.retry")} icon="refresh" secondary onPress={() => void groups.load()} />
                ) : (
                  <Txt color={aqaColors.textMuted}>{t("common.loading")}</Txt>
                )}
              </View>
            ) : (
              <>
                <NextSession progress={p} onShowCard={() => (qr ? setShowQr(true) : router.navigate("/cards"))} />
                {p.card ? (
                  <Rise index={1}>
                    <PlanRow progress={p} />
                  </Rise>
                ) : null}
                {moneyState(p) === "paid" ? (
                  <Rise index={2}>
                    <MoneyCard progress={p} />
                  </Rise>
                ) : null}
                <Rise index={3}>
                  <BadgeRow progress={p} />
                </Rise>
              </>
            )}

            <LatestPost />
            <SeaRow />

            {qr ? (
              <QrModal
                visible={showQr}
                onClose={() => setShowQr(false)}
                name={p.swimmer.fullName}
                code={p.swimmer.swimId}
                qrDataUrl={qr}
                hint={t("cards.hint_coach")}
              />
            ) : null}
          </>
        );
      }}
    </SwimmerScreen>
  );
}

const styles = StyleSheet.create({
  block: { borderRadius: 8, overflow: "hidden", backgroundColor: aqaColors.surface },
  ocean: { minHeight: 236, padding: 16, justifyContent: "space-between", gap: 16 },
  chips: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 },
  chip: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 4, overflow: "hidden", backgroundColor: "#000000" },
  buttons: { flexDirection: "row", gap: 8, padding: 12 },
  absentNote: { paddingHorizontal: 16, paddingBottom: 14 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    padding: 12,
    borderRadius: 8,
    backgroundColor: aqaColors.surface,
  },
  cardThumb: { width: 104, height: 61, borderRadius: 5 },
  badge: { width: 64, height: 64 },
  postRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 12,
    paddingVertical: 14,
    borderTopWidth: 1,
    borderTopColor: aqaColors.border,
  },
  proposed: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: aqaColors.warning,
    backgroundColor: aqaColors.statusWarningSoft,
  },
  findHero: { minHeight: 160, padding: 16, justifyContent: "flex-end", gap: 4 },
});
