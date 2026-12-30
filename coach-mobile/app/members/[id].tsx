import React, { useEffect, useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { coachApiClient, CoachApiError } from "../../src/api/client";
import {
  AQA_OFFICIAL_BADGES,
  AQA_PEDAGOGICAL_STAGES,
  getBadgeLabel,
  getStageLabel,
} from "../../src/assets/badges";
import {
  AqaBadgeImage,
  AqaBottomBar,
  AqaButton,
  AqaEmpty,
  AqaLoadError,
  AqaLoading,
  AqaRadar,
  AqaRow,
  AqaScreen,
  AqaScreenHeader,
  AqaSection,
  AqaStats,
  AqaStrokeLanes,
  AqaTag,
  Icon,
  Txt,
} from "../../src/components/AqaUi";
import { normalizeMember, type SwimMemberSummary } from "../../src/contract";
import { formatCategory, formatDay, formatRate } from "../../src/i18n/format";
import { tell } from "../../src/social";
import { useCoachStore } from "../../src/state/CoachStore";
import { AqaTokens, aqaColors as C } from "../../src/theme/tokens";

interface ReviewHistoryItem {
  id: string;
  createdAt: string;
  coachName: string;
  overallLevel: string;
  evaluatorNotes?: string | null;
  sessionVolumeMeters?: number | null;
  bars?: Record<string, number>;
}

export default function SwimmerProfileDossierScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { t, locale, bootstrap, loadChatThreads } = useCoachStore();

  const [loading, setLoading] = useState(true);
  const [member, setMember] = useState<SwimMemberSummary | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [reviews, setReviews] = useState<ReviewHistoryItem[]>([]);
  const [openingChat, setOpeningChat] = useState(false);

  const writeToFamily = async (swimmerId: string) => {
    setOpeningChat(true);
    try {
      const threadId = await coachApiClient.openChatThread({ swimmerId });
      void loadChatThreads(true);
      router.push(`/messages/${threadId}`);
    } catch (err) {
      void tell(
        t("common.error"),
        err instanceof CoachApiError && err.isNetworkError ? t("messages.offline") : t("messages.open_error")
      );
    } finally {
      setOpeningChat(false);
    }
  };

  useEffect(() => {
    if (!id) return;
    (async () => {
      try {
        setLoading(true);
        const res = await coachApiClient.getMemberProfile(id);
        const mRaw =
          res.member && typeof res.member === "object"
            ? (res.member as Record<string, unknown>)
            : res;
        setMember(normalizeMember(mRaw));

        const rawRevs = Array.isArray(res.reviews)
          ? (res.reviews as Array<Record<string, unknown>>)
          : Array.isArray(res.techReviews)
          ? (res.techReviews as Array<Record<string, unknown>>)
          : [];

        setReviews(
          rawRevs.map((r, idx) => {
            const skills =
              r.skills && typeof r.skills === "object"
                ? (r.skills as Record<string, unknown>)
                : {};
            const meta =
              skills._meta && typeof skills._meta === "object"
                ? (skills._meta as Record<string, unknown>)
                : {};
            const bars =
              skills.bars && typeof skills.bars === "object"
                ? (skills.bars as Record<string, number>)
                : undefined;
            const coachObj =
              r.coach && typeof r.coach === "object"
                ? (r.coach as Record<string, unknown>)
                : null;
            return {
              id: String(r.id || `rev-${idx}`),
              createdAt: String(r.createdAt || "").slice(0, 10),
              coachName: String(
                r.coachName || coachObj?.name || "Coach AQA"
              ),
              overallLevel: String(
                r.recommendedLevel || r.overallLevel || "Evaluation AQA"
              ),
              evaluatorNotes:
                typeof r.observation === "string"
                  ? r.observation
                  : typeof r.evaluatorNotes === "string"
                  ? r.evaluatorNotes
                  : null,
              sessionVolumeMeters:
                meta.sessionVolumeMeters != null
                  ? Number(meta.sessionVolumeMeters)
                  : null,
              bars,
            };
          })
        );
      } catch {
        const cached = (bootstrap?.swimmers ?? []).find((s) => s.id === id);
        if (cached) setMember(cached);
      } finally {
        setLoading(false);
      }
    })();
  }, [bootstrap?.swimmers, id, reloadKey]);

  // Once shown, the file stays on screen while it reloads.
  if (!member) {
    return (
      <AqaScreen>
        <AqaScreenHeader title={loading ? (bootstrap?.members.find((m) => m.id === id)?.fullName ?? t("common.loading")) : t("common.error")} />
        {loading ? (
          <AqaLoading />
        ) : (
          <AqaLoadError text={t("errors.review_load_failed")} onRetry={() => setReloadKey((k) => k + 1)} />
        )}
      </AqaScreen>
    );
  }

  const activeStageIndex = AQA_PEDAGOGICAL_STAGES.findIndex(
    (s) => s.key === member.stageKey
  );
  const unlockedSet = new Set(
    member.unlockedBadges.map((b) => b.toLowerCase())
  );
  unlockedSet.add(member.badgeKey.toLowerCase());

  return (
    <AqaScreen>
      <AqaScreenHeader title={t("member.file_title")} />

      <ScrollView style={styles.flex} contentContainerStyle={{ paddingBottom: AqaTokens.spacing.lg }}>
        <View style={styles.hero}>
          <AqaBadgeImage asset={member.badgeAsset} size={112} />
          <View style={styles.flex}>
            <Txt v="screen" style={{ textTransform: "none" }} accessibilityRole="header">
              {member.fullName}
            </Txt>
            <Txt color={C.textMuted}>
              {[member.groupName || formatCategory(member.category, locale), member.swimId ? `#${member.swimId}` : null]
                .filter(Boolean)
                .join(" · ")}
            </Txt>
            <Txt v="strong" color={C.primary}>
              {member.badgeLabel} · {member.stageLabel}
            </Txt>
            {member.isNewClient ? <AqaTag label={t("common.new")} tone="primary" /> : null}
          </View>
        </View>

        <AqaStats
          items={[
            { value: member.totalPresences, label: t("attendance.present_plural") },
            { value: member.totalAbsences, label: t("attendance.absent_plural") },
            { value: formatRate(member), label: t("member.kpi_rate") },
            { value: `${member.totalDistanceMeters} m`, label: t("member.kpi_volume") },
          ]}
        />

        {member.wordFromCoach ? (
          <AqaSection title={t("member.word_title")}>
            <Txt>{member.wordFromCoach}</Txt>
          </AqaSection>
        ) : null}

        <AqaSection title={t("suivi.bars_title")}>
          <AqaRadar bars={member.bars} />
          <AqaStrokeLanes bars={member.bars} />
          <Txt v="meta" color={C.textMuted}>
            {t("member.bars_subtitle")}
          </Txt>
        </AqaSection>

        <AqaSection title={t("member.records_title")} />
        <AqaStats
          items={[
            { value: member.record50m ?? "--", label: t("session.record_50m") },
            { value: member.recordApnea ?? "--", label: t("session.record_apnea") },
            { value: member.weightKg ?? "--", label: t("suivi.weight_kg") },
            { value: member.heightCm ?? "--", label: t("suivi.height_cm") },
          ]}
        />

        <AqaSection title={t("member.path_title")}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.bleed}
            contentContainerStyle={{ gap: 4 }}
          >
            {AQA_PEDAGOGICAL_STAGES.map((stage, idx) => {
              const isCurrent = stage.key === member.stageKey;
              const isReached = activeStageIndex >= 0 ? idx <= activeStageIndex : idx === 0;
              return (
                <View
                  key={stage.key}
                  accessible
                  accessibilityLabel={`${getStageLabel(stage, locale)}${
                    isCurrent
                      ? `, ${t("member.stage_current")}`
                      : isReached
                        ? `, ${t("member.stage_reached")}`
                        : ""
                  }`}
                  style={[styles.stage, isCurrent && styles.stageCurrent]}
                >
                  <AqaBadgeImage asset={stage.asset} size={64} dim={!isReached} />
                  <Txt v="tiny" color={isCurrent ? C.primary : C.textMuted} numberOfLines={1}>
                    {getStageLabel(stage, locale)}
                  </Txt>
                </View>
              );
            })}
          </ScrollView>
        </AqaSection>

        <AqaSection
          title={t("member.trophy_title")}
          aside={
            <Txt v="label" color={C.textMuted}>
              {t("member.badges_unlocked", { count: unlockedSet.size })}
            </Txt>
          }
        >
          <View style={styles.badges}>
            {AQA_OFFICIAL_BADGES.map((badge) => {
              const unlocked = unlockedSet.has(badge.key.toLowerCase());
              return (
                <View
                  key={badge.key}
                  accessible
                  accessibilityLabel={`${getBadgeLabel(badge, locale)}, ${
                    unlocked ? t("member.badge_unlocked") : t("member.badge_locked")
                  }`}
                  style={styles.badge}
                >
                  <AqaBadgeImage asset={badge.asset} size={68} dim={!unlocked} />
                  {!unlocked ? (
                    <View style={styles.lock}>
                      <Icon name="lock-closed" size={14} color={C.text} />
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        </AqaSection>

        <AqaSection title={t("member.reviews_count", { count: reviews.length })} />
        {reviews.length === 0 ? <AqaEmpty icon="document-text-outline" text={t("member.empty_history")} /> : null}
        {reviews.map((rev) => (
          <AqaRow key={rev.id} style={styles.review}>
            <View style={styles.line}>
              <Txt v="name" style={styles.flex}>
                {rev.overallLevel}
              </Txt>
              <Txt v="label" color={C.textMuted}>
                {formatDay(rev.createdAt, locale)}/{rev.createdAt.slice(2, 4)}
              </Txt>
            </View>
            <Txt v="meta" color={C.textMuted}>
              {rev.coachName}
              {rev.sessionVolumeMeters ? ` · ${rev.sessionVolumeMeters} m` : ""}
            </Txt>
            {rev.evaluatorNotes ? <Txt>{rev.evaluatorNotes}</Txt> : null}
          </AqaRow>
        ))}
      </ScrollView>

      <AqaBottomBar>
        <AqaButton
          label={t("messages.write_family")}
          icon="chatbubble-outline"
          kind="secondary"
          loading={openingChat}
          onPress={() => void writeToFamily(member.id)}
          style={styles.flex}
        />
        <AqaButton
          label={t("suivi.new_review")}
          onPress={() => router.push(`/members/${member.id}/review`)}
          style={styles.flex}
        />
      </AqaBottomBar>
    </AqaScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  line: { flexDirection: "row", alignItems: "center", gap: 8 },
  hero: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingBottom: 16 },
  bleed: { flexGrow: 0, marginHorizontal: -16, paddingHorizontal: 10 },
  stage: { width: 92, alignItems: "center", gap: 6, padding: 6, borderRadius: 4, borderWidth: 1, borderColor: "transparent" },
  stageCurrent: { backgroundColor: C.surfaceSelected, borderColor: C.primary },
  badges: { flexDirection: "row", flexWrap: "wrap", rowGap: 12 },
  // Five by three. The medals carry their own name; the label is read by screen readers.
  badge: { width: "20%", alignItems: "center" },
  lock: { position: "absolute", top: 27 },
  review: { flexDirection: "column", alignItems: "stretch", gap: 2 },
});
