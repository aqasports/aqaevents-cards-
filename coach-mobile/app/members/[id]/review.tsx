import React, { useEffect, useState } from "react";
import { Alert, ScrollView, StyleSheet, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { coachApiClient } from "../../../src/api/client";
import { AQA_OFFICIAL_BADGES, getBadgeLabel } from "../../../src/assets/badges";
import {
  AqaBadgePicker,
  AqaBottomBar,
  AqaButton,
  AqaField,
  AqaHonorPicker,
  AqaIconButton,
  AqaLoadError,
  AqaLoading,
  AqaScreen,
  AqaScreenHeader,
  AqaSection,
  AqaSegmented,
  AqaStrokeEditor,
  Icon,
  Txt,
} from "../../../src/components/AqaUi";
import {
  normalizeMember,
  type HonorBadgeType,
  type StrokeBarKey,
  type StrokeBars,
} from "../../../src/contract";
import { canHaveVolume } from "../../../src/contract/rules";
import { useCoachStore } from "../../../src/state/CoachStore";
import { AqaTokens, aqaColors as C } from "../../../src/theme/tokens";

export default function TechReviewAndBilanFormScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { t, locale, refreshWorkspace, isRtl, bootstrap } = useCoachStore();

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [saving, setSaving] = useState(false);
  const [currentStep, setCurrentStep] = useState<number>(0);
  const [swimmerName, setSwimmerName] = useState("Nageur AQA");

  const [bars, setBars] = useState<StrokeBars>({
    basics: 0,
    crawl: 0,
    backstroke: 0,
    breaststroke: 0,
    butterfly: 0,
  });
  const [lastTouchedBar, setLastTouchedBar] = useState<StrokeBarKey>("basics");

  const [storedTotalDistance, setStoredTotalDistance] = useState(0);
  const [sessionVolumeMeters, setSessionVolumeMeters] = useState("");
  const [observation, setObservation] = useState("");
  const [record50m, setRecord50m] = useState("");
  const [recordApnea, setRecordApnea] = useState("");
  const [recordsUnlocked, setRecordsUnlocked] = useState(false);
  const [weightKg, setWeightKg] = useState("");
  const [heightCm, setHeightCm] = useState("");
  const [selectedBadgeKey, setSelectedBadgeKey] = useState<string | null>(null);
  const [honorRequestType, setHonorRequestType] =
    useState<HonorBadgeType | null>(null);
  const [wordFromCoach, setWordFromCoach] = useState("");

  const [monthHonorLocked, setMonthHonorLocked] = useState(false);
  const [monthHonorWinner, setMonthHonorWinner] = useState<string | null>(null);
  const [yearHonorLocked, setYearHonorLocked] = useState(false);
  const [yearHonorWinner, setYearHonorWinner] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    (async () => {
      try {
        setLoading(true);
        setLoadError(false);
        const res = await coachApiClient.getMemberProfile(id);
        const mRaw =
          res.member && typeof res.member === "object"
            ? (res.member as Record<string, unknown>)
            : res;
        const m = normalizeMember(mRaw);
        setSwimmerName(m.fullName);
        setBars(m.bars);
        setLastTouchedBar(m.lastTouchedBar);
        setStoredTotalDistance(m.totalDistanceMeters);
        if (m.record50m != null) setRecord50m(String(m.record50m));
        if (m.recordApnea != null) setRecordApnea(String(m.recordApnea));
        if (m.weightKg != null) setWeightKg(String(m.weightKg));
        if (m.heightCm != null) setHeightCm(String(m.heightCm));
        if (m.badgeKey) setSelectedBadgeKey(m.badgeKey);
        if (m.wordFromCoach) setWordFromCoach(m.wordFromCoach);

        const lockStatus =
          res.honorLockStatus && typeof res.honorLockStatus === "object"
            ? (res.honorLockStatus as Record<string, unknown>)
            : null;
        if (lockStatus) {
          setMonthHonorLocked(Boolean(lockStatus.swimmerOfTheMonthLocked));
          const mw = lockStatus.swimmerOfTheMonthWinner as
            | Record<string, unknown>
            | undefined;
          setMonthHonorWinner(
            mw && typeof mw.memberName === "string" ? mw.memberName : null
          );
          setYearHonorLocked(Boolean(lockStatus.swimmerOfTheYearLocked));
          const yw = lockStatus.swimmerOfTheYearWinner as
            | Record<string, unknown>
            | undefined;
          setYearHonorWinner(
            yw && typeof yw.memberName === "string" ? yw.memberName : null
          );
        }
      } catch {
        setLoadError(true);
      } finally {
        setLoading(false);
      }
    })();
  }, [id, reloadKey]);

  const isVolumeUnlocked = canHaveVolume(bars, lastTouchedBar);

  const handleSave = async () => {
    if (!id || saving) return;
    setSaving(true);
    try {
      const selectedBadgeDef = selectedBadgeKey
        ? AQA_OFFICIAL_BADGES.find((b) => b.key === selectedBadgeKey)
        : null;
      const volNum = isVolumeUnlocked ? Number(sessionVolumeMeters) : 0;
      const r50 = Number(record50m);
      const rApnea = Number(recordApnea);
      const wKg = Number(weightKg);
      const hCm = Number(heightCm);

      const res = await coachApiClient.submitReview(id, {
        bars,
        lastTouchedBar,
        sessionVolumeMeters: volNum > 0 ? volNum : null,
        record50m: r50 > 0 ? r50 : null,
        recordApnea: rApnea > 0 ? rApnea : null,
        weightKg: wKg > 0 ? wKg : null,
        heightCm: hCm > 0 ? hCm : null,
        wordFromCoach: wordFromCoach.trim() || null,
        observation: observation.trim() || null,
        awardedBadgeKey: selectedBadgeDef ? selectedBadgeDef.key : null,
        recommendedLevel: selectedBadgeDef
          ? getBadgeLabel(selectedBadgeDef, locale)
          : null,
        honorRequestType,
      });

      await refreshWorkspace();
      Alert.alert(
        t("app.title"),
        res.mode === "online" ? t("suivi.saved_online") : t("suivi.saved_offline")
      );
      router.back();
    } catch (err) {
      Alert.alert(
        t("common.error"),
        err instanceof Error ? err.message : t("common.error")
      );
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <AqaScreen>
        <AqaScreenHeader title={bootstrap?.members.find((m) => m.id === id)?.fullName ?? t("common.loading")} />
        <AqaLoading />
      </AqaScreen>
    );
  }

  if (loadError) {
    // Never show a blank form after a failed load: saving it would replace the real progress.
    return (
      <AqaScreen>
        <AqaScreenHeader title={t("common.error")} />
        <AqaLoadError text={t("errors.review_load_failed")} onRetry={() => setReloadKey((k) => k + 1)} />
      </AqaScreen>
    );
  }

  const projectedTotalMeters =
    storedTotalDistance + (isVolumeUnlocked ? Number(sessionVolumeMeters) || 0 : 0);

  return (
    <AqaScreen>
      <AqaScreenHeader title={swimmerName} />
      <AqaSegmented
        labels={[t("review.step_eval"), t("review.step_bilan")]}
        value={currentStep}
        onChange={setCurrentStep}
      />

      <ScrollView
        key={currentStep}
        style={styles.flex}
        contentContainerStyle={{ paddingBottom: AqaTokens.spacing.lg }}
        keyboardShouldPersistTaps="handled"
      >
        {currentStep === 0 ? (
          <View style={styles.editor}>
            <AqaStrokeEditor
              detailed
              bars={bars}
              active={lastTouchedBar}
              onSelect={setLastTouchedBar}
              onChange={(key, nextVal) => {
                setLastTouchedBar(key);
                setBars((prev) => ({ ...prev, [key]: nextVal }));
              }}
            />
            <Txt v="meta" color={C.textMuted} style={{ marginTop: AqaTokens.spacing.sm }}>
              {t("member.bars_subtitle")}
            </Txt>
          </View>
        ) : (
          <>
            <AqaSection
              title={t("review.session_title")}
              aside={
                <Txt v="label" color={C.textMuted}>
                  {t("session.total_meters", { meters: projectedTotalMeters })}
                </Txt>
              }
            >
              {!isVolumeUnlocked ? (
                <View style={styles.hint}>
                  <Icon name="lock-closed-outline" />
                  <Txt color={C.textMuted} style={styles.flex}>
                    {t("suivi.volume_locked_hint")}
                  </Txt>
                </View>
              ) : (
                <AqaField
                  label={t("suivi.volume_meters")}
                  value={sessionVolumeMeters}
                  onChangeText={setSessionVolumeMeters}
                  keyboardType="numeric"
                  placeholder="800"
                />
              )}
              <View style={styles.fields}>
                <AqaField
                  label={t("suivi.weight_kg")}
                  value={weightKg}
                  onChangeText={setWeightKg}
                  keyboardType="decimal-pad"
                />
                <AqaField
                  label={t("suivi.height_cm")}
                  value={heightCm}
                  onChangeText={setHeightCm}
                  keyboardType="decimal-pad"
                />
              </View>
            </AqaSection>

            <AqaSection
              title={t("session.records_title")}
              aside={
                <AqaButton
                  compact
                  kind="secondary"
                  icon={recordsUnlocked ? "lock-closed-outline" : "create-outline"}
                  label={recordsUnlocked ? t("session.records_lock") : t("review.new_record")}
                  onPress={() => setRecordsUnlocked((prev) => !prev)}
                />
              }
            >
              <View style={styles.fields}>
                <AqaField
                  label={t("session.record_50m")}
                  value={record50m}
                  editable={recordsUnlocked}
                  onChangeText={setRecord50m}
                  keyboardType="decimal-pad"
                />
                <AqaField
                  label={t("session.record_apnea")}
                  value={recordApnea}
                  editable={recordsUnlocked}
                  onChangeText={setRecordApnea}
                  keyboardType="decimal-pad"
                />
              </View>
            </AqaSection>

            <AqaSection title={t("session.badge_pick_title")}>
              <AqaBadgePicker value={selectedBadgeKey} onChange={setSelectedBadgeKey} />
              <AqaHonorPicker
                value={honorRequestType}
                onChange={setHonorRequestType}
                month={{ locked: monthHonorLocked, winner: monthHonorWinner }}
                year={{ locked: yearHonorLocked, winner: yearHonorWinner }}
              />
            </AqaSection>

            <AqaSection title={t("session.notes_title")}>
              <AqaField
                label={t("suivi.word_from_coach")}
                value={wordFromCoach}
                onChangeText={setWordFromCoach}
                multiline
                placeholder={t("session.word_placeholder")}
              />
              <AqaField
                label={t("suivi.observation")}
                value={observation}
                onChangeText={setObservation}
                multiline
                placeholder={t("session.observation_placeholder")}
              />
            </AqaSection>
          </>
        )}
      </ScrollView>

      <AqaBottomBar>
        {currentStep === 1 ? (
          <AqaIconButton
            icon={isRtl ? "arrow-forward" : "arrow-back"}
            label={t("common.previous_step")}
            onPress={() => setCurrentStep(0)}
          />
        ) : null}
        {currentStep === 0 ? (
          <AqaButton
            label={t("common.next")}
            accessibilityLabel={`${t("common.next")}: ${t("review.step_bilan")}`}
            onPress={() => setCurrentStep(1)}
            style={styles.flex}
          />
        ) : (
          <AqaButton
            label={t("review.save")}
            loading={saving}
            onPress={() => void handleSave()}
            style={styles.flex}
          />
        )}
      </AqaBottomBar>
    </AqaScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  editor: { padding: AqaTokens.spacing.md },
  fields: { flexDirection: "row", gap: AqaTokens.spacing.sm },
  hint: { flexDirection: "row", gap: AqaTokens.spacing.xs },
});
