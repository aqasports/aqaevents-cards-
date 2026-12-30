import React, { useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { useRouter } from "expo-router";
import { coachApiClient, errorText } from "../../src/api/client";
import {
  AqaButton,
  AqaEmpty,
  AqaField,
  AqaRow,
  AqaScreen,
  AqaSegmented,
  AqaSheet,
  AqaTag,
  Txt,
} from "../../src/components/AqaUi";
import { AqaTabHeader } from "../../src/components/TabHeader";
import type { ReplacementItem } from "../../src/contract";
import { formatCategory, formatDay, formatTimeRange } from "../../src/i18n/format";
import { tell } from "../../src/social";
import { useCoachStore } from "../../src/state/CoachStore";
import { AqaTokens, aqaColors as C } from "../../src/theme/tokens";

const STATUS_TONE: Record<string, "success" | "warning" | "danger"> = {
  accepted: "success",
  assigned: "success",
  completed: "success",
  approved: "success",
  proposed: "warning",
  pending: "warning",
  declined: "danger",
  rejected: "danger",
};

export default function ReplacementsScreen() {
  const router = useRouter();
  const { bootstrap, isRefreshing, refreshWorkspace, t, locale } = useCoachStore();

  const [selectedSegment, setSelectedSegment] = useState<number>(0);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [declineModalId, setDeclineModalId] = useState<string | null>(null);
  const [declineReason, setDeclineReason] = useState("");

  const pending = bootstrap?.pendingRequests ?? [];
  const active = bootstrap?.activeReplacements ?? [];
  const absences = bootstrap?.myAbsences ?? [];

  const handleRespond = async (
    id: string,
    accept: boolean,
    reason?: string
  ) => {
    setBusyId(id);
    try {
      await coachApiClient.respondReplacement(id, accept, reason);
      await refreshWorkspace();
    } catch (err) {
      void tell(t("common.error"), errorText(err, t));
    } finally {
      setBusyId(null);
    }
  };

  const when = (rep: ReplacementItem) => `${formatDay(rep.sessionDate, locale)} · ${formatTimeRange(rep.startTime, rep.endTime)}`;

  return (
    <AqaScreen>
      <AqaTabHeader title={t("replacements.short_title")} subtitle={t("replacements.subtitle")} />
      <AqaSegmented
        labels={[
          `${t("replacements.tab_requests")} (${pending.length})`,
          `${t("replacements.tab_active")} (${active.length})`,
          `${t("replacements.tab_absences")} (${absences.length})`,
        ]}
        value={selectedSegment}
        onChange={setSelectedSegment}
      />
      <ScrollView
        style={styles.flex}
        contentContainerStyle={{ paddingBottom: AqaTokens.spacing.lg }}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={refreshWorkspace}
            tintColor={C.primary}
            colors={[C.primary]}
            progressBackgroundColor={C.surfaceControl}
          />
        }
      >
        {selectedSegment === 0
          ? pending.map((rep) => (
              <AqaRow key={rep.id} style={styles.block}>
                <Txt v="name">{t("today.coverage_for", { name: rep.originalCoachName })}</Txt>
                <Txt>{rep.groupName}</Txt>
                <Txt>{when(rep)}</Txt>
                <Txt v="meta" color={C.textMuted}>
                  {[rep.category ? formatCategory(rep.category, locale) : null, rep.pool].filter(Boolean).join(" · ")}
                </Txt>
                {rep.reason ? (
                  <Txt v="meta" color={C.textMuted}>
                    {t("replacements.reason_prefix")} {rep.reason}
                  </Txt>
                ) : null}
                <View style={styles.actions}>
                  <AqaButton
                    label={t("replacements.decline")}
                    kind="secondary"
                    loading={busyId === rep.id}
                    onPress={() => {
                      setDeclineReason("");
                      setDeclineModalId(rep.id);
                    }}
                    style={styles.flex}
                  />
                  <AqaButton
                    label={t("replacements.accept")}
                    loading={busyId === rep.id}
                    onPress={() => void handleRespond(rep.id, true)}
                    style={styles.flex}
                  />
                </View>
              </AqaRow>
            ))
          : null}
        {selectedSegment === 0 && pending.length === 0 ? (
          <AqaEmpty icon="mail-open-outline" text={t("replacements.empty_pending")} />
        ) : null}

        {selectedSegment === 1
          ? active.map((rep) => (
              <AqaRow key={rep.id} style={styles.block}>
                <Txt v="name">{rep.groupName}</Txt>
                <Txt>{t("replacements.covers", { from: rep.replacementCoachName ?? "--", to: rep.originalCoachName })}</Txt>
                <Txt v="meta" color={C.textMuted}>
                  {when(rep)} · {rep.pool}
                </Txt>
                <AqaTag label={t(`status.${rep.status.toLowerCase()}`)} tone={STATUS_TONE[rep.status.toLowerCase()] ?? "neutral"} />
              </AqaRow>
            ))
          : null}
        {selectedSegment === 1 && active.length === 0 ? (
          <AqaEmpty icon="swap-horizontal-outline" text={t("replacements.empty_active")} />
        ) : null}

        {selectedSegment === 2
          ? absences.map((abs) => (
              <AqaRow key={abs.id} style={styles.block}>
                <Txt v="name">
                  {abs.startDate === abs.endDate
                    ? formatDay(abs.startDate, locale)
                    : `${formatDay(abs.startDate, locale)} - ${formatDay(abs.endDate, locale)}`}
                </Txt>
                <Txt>
                  {t("replacements.reason_prefix")} {abs.reason}
                </Txt>
                {abs.notes ? (
                  <Txt v="meta" color={C.textMuted}>
                    {abs.notes}
                  </Txt>
                ) : null}
                <AqaTag label={t(`status.${abs.status.toLowerCase()}`)} tone={STATUS_TONE[abs.status.toLowerCase()] ?? "neutral"} />
              </AqaRow>
            ))
          : null}
        {selectedSegment === 2 && absences.length === 0 ? (
          <AqaEmpty icon="calendar-clear-outline" text={t("replacements.empty_absences")} />
        ) : null}
      </ScrollView>

      <View style={styles.footer}>
        <AqaButton
          label={t("replacements.declare_absence")}
          icon="add"
          kind={selectedSegment === 0 && pending.length > 0 ? "secondary" : "primary"}
          onPress={() => router.push("/absences/new")}
        />
      </View>

      <AqaSheet visible={declineModalId != null} onClose={() => setDeclineModalId(null)} title={t("replacements.decline_title")}>
        <AqaField
          label={t("replacements.decline_hint")}
          value={declineReason}
          onChangeText={setDeclineReason}
          placeholder={t("replacements.decline_placeholder")}
        />
        <View style={styles.actions}>
          <AqaButton label={t("common.cancel")} kind="secondary" onPress={() => setDeclineModalId(null)} style={styles.flex} />
          <AqaButton
            label={t("replacements.decline")}
            kind="danger"
            onPress={() => {
              const target = declineModalId;
              setDeclineModalId(null);
              if (target) {
                void handleRespond(target, false, declineReason.trim());
              }
            }}
            style={styles.flex}
          />
        </View>
      </AqaSheet>
    </AqaScreen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  block: { flexDirection: "column", alignItems: "stretch", gap: 2, paddingVertical: 14 },
  actions: { flexDirection: "row", gap: AqaTokens.spacing.xs, marginTop: AqaTokens.spacing.sm },
  footer: { padding: AqaTokens.spacing.sm, borderTopWidth: 1, borderTopColor: C.border },
});
