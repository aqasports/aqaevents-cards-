import React, { useState } from "react";
import { Alert, ScrollView, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { coachApiClient } from "../../src/api/client";
import {
  AqaBottomBar,
  AqaButton,
  AqaChips,
  AqaField,
  AqaNotice,
  AqaScreen,
  AqaScreenHeader,
  AqaSection,
  Txt,
} from "../../src/components/AqaUi";
import { localToday } from "../../src/i18n/format";
import { useCoachStore } from "../../src/state/CoachStore";
import { AqaTokens, aqaColors as C } from "../../src/theme/tokens";

const REASONS = [
  { key: "Personal", labelFr: "Personnel", labelEn: "Personal", labelAr: "شخصي" },
  {
    key: "Sickness",
    labelFr: "Maladie",
    labelEn: "Sickness",
    labelAr: "صحي / عطلة مرضية",
  },
  {
    key: "Competition",
    labelFr: "Compétition officielle",
    labelEn: "Official competition",
    labelAr: "منافسة رسمية",
  },
  {
    key: "Training / Seminar",
    labelFr: "Formation / Stage AQA",
    labelEn: "AQA training",
    labelAr: "تربص / دورة تكوينية",
  },
  {
    key: "Other",
    labelFr: "Autre motif",
    labelEn: "Other",
    labelAr: "سبب آخر",
  },
];

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidIsoDate(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export default function RequestAbsenceScreen() {
  const router = useRouter();
  const { bootstrap, user, t, locale, refreshWorkspace } = useCoachStore();

  const today = localToday();
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [reason, setReason] = useState("Personal");
  const [substituteCoachId, setSubstituteCoachId] = useState<string>("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  // Errors show only after the coach has tried to submit, then update live.
  const [attempted, setAttempted] = useState(false);

  const currentCoachId = user?.coachId || user?.id || "";
  const colleagues = (bootstrap?.allCoaches ?? []).filter(
    (c) => c.id !== currentCoachId && c.role !== "assistant"
  );

  const startError = !isValidIsoDate(startDate) ? t("absence.date_format_error") : null;
  const endError = !isValidIsoDate(endDate)
    ? t("absence.date_format_error")
    : !startError && endDate < startDate
    ? t("absence.end_before_start")
    : null;
  const formValid = !startError && !endError;

  const handleSubmit = async () => {
    if (submitting) return;
    setAttempted(true);
    if (!formValid) return;
    setSubmitting(true);
    try {
      await coachApiClient.declareAbsence({
        startDate,
        endDate,
        reason,
        notes: notes.trim(),
        ...(substituteCoachId ? { substituteCoachId } : {}),
      });
      await refreshWorkspace();
      router.back();
    } catch (err) {
      Alert.alert(
        t("common.error"),
        err instanceof Error ? err.message : t("common.error")
      );
    } finally {
      setSubmitting(false);
    }
  };

  const showStartError = attempted && startError;
  const showEndError = attempted && endError;

  return (
    <AqaScreen>
      <AqaScreenHeader title={t("replacements.declare_absence")} />

      <ScrollView
        style={styles.flex}
        contentContainerStyle={{ paddingBottom: AqaTokens.spacing.lg }}
        keyboardShouldPersistTaps="handled"
      >
        <AqaSection title={t("absence.period_title")}>
          <View style={styles.dates}>
            <AqaField
              label={t("replacements.start_date")}
              value={startDate}
              onChangeText={setStartDate}
              error={showStartError || null}
              keyboardType="numbers-and-punctuation"
              maxLength={10}
              autoCorrect={false}
              placeholder="YYYY-MM-DD"
            />
            <AqaField
              label={t("replacements.end_date")}
              value={endDate}
              onChangeText={setEndDate}
              error={showEndError || null}
              keyboardType="numbers-and-punctuation"
              maxLength={10}
              autoCorrect={false}
              placeholder="YYYY-MM-DD"
            />
          </View>
        </AqaSection>

        <AqaSection title={t("replacements.reason")}>
          <AqaChips
            wrap
            label={t("replacements.reason")}
            options={REASONS.map((r) => ({
              key: r.key,
              label: locale === "ar" ? r.labelAr : locale === "en" ? r.labelEn : r.labelFr,
            }))}
            value={reason}
            onChange={setReason}
          />
        </AqaSection>

        <AqaSection title={t("absence.substitute_title")}>
          <Txt v="meta" color={C.textMuted}>
            {t("absence.substitute_subtitle")}
          </Txt>
          <AqaChips
            wrap
            label={t("absence.substitute_title")}
            options={[
              { key: "", label: t("absence.open_broadcast") },
              ...colleagues.map((c) => ({ key: c.id, label: c.name })),
            ]}
            value={substituteCoachId}
            onChange={(key) => setSubstituteCoachId(substituteCoachId === key ? "" : key)}
          />
        </AqaSection>

        <AqaSection title={t("replacements.details")}>
          <AqaField
            label={t("absence.notes_label")}
            value={notes}
            onChangeText={setNotes}
            multiline
            placeholder={t("absence.notes_placeholder")}
          />
        </AqaSection>
      </ScrollView>

      {attempted && !formValid ? <AqaNotice icon="alert-circle" tone="danger" text={t("absence.fix_errors")} /> : null}
      <AqaBottomBar>
        <AqaButton
          label={t("replacements.submit_absence")}
          loading={submitting}
          onPress={() => void handleSubmit()}
          style={styles.flex}
        />
      </AqaBottomBar>
    </AqaScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  dates: { flexDirection: "row", gap: AqaTokens.spacing.sm },
});
