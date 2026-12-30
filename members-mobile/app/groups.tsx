import React, { useState } from "react";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import {
  AqaAmbientBackground,
  AqaDoubleBezelCard,
  AqaErrorBanner,
  AqaIslandButton,
  AqaScreenHeader,
  AqaSectionHeader,
  AqaSegmentedControl,
  AqaTextField,
} from "../src/components/AqaUi";
import { GroupFinder, useGroups } from "../src/components/GroupFinder";
import { MemberApiError, memberApiClient } from "../src/api/client";
import {
  MEMBER_GROUP_REQUEST_NOTE_MAX,
  type MemberGroupOption,
  type MemberGroupRequest,
  type MemberGroupRequestKind,
} from "../src/contract";
import { formatDate, formatGroupSlots } from "../src/i18n/format";
import { ask as askFirst } from "../src/social";
import { useMemberStore } from "../src/state/MemberStore";
import { AqaTokens, aqaColors, aqaFonts } from "../src/theme/tokens";

type Translate = (key: string, params?: Record<string, string | number>) => string;

function errorText(t: Translate, err: unknown): string {
  return t(`errors.${err instanceof MemberApiError ? err.code : "SERVER_ERROR"}`);
}

function GroupLine({ group }: { group: MemberGroupOption }) {
  const { t } = useMemberStore();
  return (
    <View style={styles.groupLine}>
      <Ionicons name="people-outline" size={AqaTokens.icon.sm} color={aqaColors.accent} accessible={false} />
      <View style={{ flex: 1 }}>
        <Text style={styles.groupName}>{group.name}</Text>
        {group.slots.length > 0 ? <Text style={styles.muted}>{formatGroupSlots(t, group.slots)}</Text> : null}
      </View>
    </View>
  );
}

/** A selectable group row (radio): the group to leave. */
function GroupChoice({
  group,
  selected,
  onSelect,
}: {
  group: MemberGroupOption;
  selected: boolean;
  onSelect: () => void;
}) {
  const { t } = useMemberStore();
  const slots = formatGroupSlots(t, group.slots);
  return (
    <Pressable
      onPress={onSelect}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={[group.name, slots].filter(Boolean).join(", ")}
      android_ripple={{ color: aqaColors.rippleLight }}
      style={({ pressed }) => [styles.choice, selected && styles.choiceSelected, pressed && { opacity: 0.82 }]}
    >
      <Ionicons
        name={selected ? "radio-button-on" : "radio-button-off"}
        size={AqaTokens.icon.md}
        color={selected ? aqaColors.accent : aqaColors.textMuted}
        accessible={false}
      />
      <View style={{ flex: 1 }}>
        <Text style={styles.groupName}>{group.name}</Text>
        {slots ? <Text style={styles.muted}>{slots}</Text> : null}
      </View>
    </Pressable>
  );
}

function requestTitle(t: Translate, r: MemberGroupRequest): string {
  if (r.kind === "add") return t("groups.request_add", { group: r.toGroupName });
  return r.fromGroupName
    ? t("groups.request_move_from", { from: r.fromGroupName, group: r.toGroupName })
    : t("groups.request_move", { group: r.toGroupName });
}

const STATUS_COLOR: Record<MemberGroupRequest["status"], string> = {
  pending: aqaColors.warning,
  approved: aqaColors.success,
  rejected: aqaColors.dangerText,
  cancelled: aqaColors.textMuted,
};

/** Current groups, answer to a proposed group, change requests and their answers. */
export default function GroupsScreen() {
  const { t, activeSwimmer, refreshAll } = useMemberStore();
  const swimmerId = activeSwimmer?.id ?? null;

  const { data, loading, error, busyId, load, ask, cancel } = useGroups(swimmerId);

  const [chosenKind, setKind] = useState<MemberGroupRequestKind>("move");
  const [chosenFrom, setFromGroupId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [sent, setSent] = useState(false);

  const current = data?.current ?? [];
  // Nothing to move from: only "add" makes sense.
  const kind = current.length === 0 ? "add" : chosenKind;
  const fromGroupId = current.length === 1 ? current[0].id : current.find((g) => g.id === chosenFrom)?.id ?? null;

  const [declining, setDeclining] = useState(false);
  const [declineReason, setDeclineReason] = useState("");
  const [answering, setAnswering] = useState(false);
  const [answerMessage, setAnswerMessage] = useState<string | null>(null);

  const sendRequest = async (toGroupId: string) => {
    setSent(false);
    const ok = await ask({
      kind,
      toGroupId,
      ...(kind === "move" && fromGroupId ? { fromGroupId } : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
    });
    if (!ok) return;
    setNote("");
    setSent(true);
  };

  const confirmCancel = async (requestId: string) => {
    const yes = await askFirst({
      title: t("groups.cancel_request"),
      body: t("groups.cancel_confirm"),
      confirm: t("groups.cancel_request"),
      danger: true,
    });
    if (!yes) return;
    setSent(false);
    await cancel(requestId);
  };

  const answer = async (accept: boolean) => {
    if (!swimmerId) return;
    setAnswering(true);
    setAnswerMessage(null);
    try {
      await memberApiClient.answerProposedGroup(swimmerId, accept, accept ? undefined : declineReason.trim() || undefined);
      setAnswerMessage(accept ? t("groups.answered_accepted") : t("groups.answered_rejected"));
      setDeclining(false);
      setDeclineReason("");
      await load();
      void refreshAll();
    } catch (err) {
      setAnswerMessage(errorText(t, err));
    } finally {
      setAnswering(false);
    }
  };

  const kindValues: MemberGroupRequestKind[] = current.length === 0 ? ["add"] : ["move", "add"];

  return (
    <AqaAmbientBackground>
      <AqaScreenHeader title={t("groups.title")} subtitle={activeSwimmer?.fullName} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          refreshControl={
            <RefreshControl
              refreshing={loading && Boolean(data)}
              onRefresh={() => void load()}
              tintColor={aqaColors.accent}
              colors={[aqaColors.primary]}
            />
          }
        >
          {!data ? (
            error ? (
              <AqaDoubleBezelCard>
                <AqaErrorBanner message={error} />
                <AqaIslandButton
                  label={t("common.retry")}
                  icon="refresh"
                  secondary
                  onPress={() => void load()}
                  style={styles.spacedTop}
                />
              </AqaDoubleBezelCard>
            ) : (
              <View style={styles.loading} accessible accessibilityLabel={t("common.loading")}>
                <ActivityIndicator size="large" color={aqaColors.primary} />
              </View>
            )
          ) : (
            <>
              <AqaDoubleBezelCard style={styles.card}>
                <AqaSectionHeader title={t("groups.current")} />
                {data.current.length === 0 ? (
                  <Text style={[styles.muted, styles.spacedTop]}>{t("groups.none")}</Text>
                ) : (
                  data.current.map((g) => <GroupLine key={g.id} group={g} />)
                )}

                {data.groupStatus === "proposed" ? (
                  <View style={styles.proposedBox}>
                    <Text style={styles.subheading}>{t("groups.proposed_title")}</Text>
                    <Text style={styles.body}>{t("groups.proposed_body")}</Text>
                    {declining ? (
                      <>
                        <AqaTextField
                          nativeID="declineReason"
                          label={t("groups.decline_reason")}
                          value={declineReason}
                          onChangeText={(v) => setDeclineReason(v.slice(0, MEMBER_GROUP_REQUEST_NOTE_MAX))}
                          multiline
                          style={styles.spacedTop}
                        />
                        <View style={styles.buttonRow}>
                          <AqaIslandButton label={t("common.back")} secondary onPress={() => setDeclining(false)} style={{ flex: 1 }} />
                          <AqaIslandButton
                            label={t("groups.decline_confirm")}
                            danger
                            loading={answering}
                            onPress={() => void answer(false)}
                            style={{ flex: 1 }}
                          />
                        </View>
                      </>
                    ) : (
                      <View style={styles.buttonRow}>
                        <AqaIslandButton
                          label={t("groups.accept")}
                          success
                          loading={answering}
                          onPress={() => void answer(true)}
                          style={{ flex: 1 }}
                        />
                        <AqaIslandButton
                          label={t("groups.decline")}
                          secondary
                          onPress={() => setDeclining(true)}
                          style={{ flex: 1 }}
                        />
                      </View>
                    )}
                  </View>
                ) : null}
                {answerMessage ? (
                  <Text style={[styles.body, styles.spacedTop]} accessibilityLiveRegion="polite">
                    {answerMessage}
                  </Text>
                ) : null}
              </AqaDoubleBezelCard>

              <AqaDoubleBezelCard style={styles.card}>
                <AqaSectionHeader title={t("groups.request_title")} />
                {data.hasPendingRequest ? (
                  <Text style={[styles.body, styles.spacedTop]}>{t("groups.pending_block")}</Text>
                ) : (
                  <>
                    <Text style={[styles.muted, styles.spacedTop]}>{t("groups.request_info")}</Text>
                    {kindValues.length > 1 ? (
                      <View style={styles.spacedTop}>
                        <AqaSegmentedControl
                          values={kindValues}
                          labels={kindValues.map((k) => t(k === "move" ? "groups.kind_move" : "groups.kind_add"))}
                          selectedValue={kind}
                          onValueChanged={setKind}
                        />
                      </View>
                    ) : null}

                    {kind === "move" && current.length > 1 ? (
                      <View style={styles.spacedTop} accessibilityRole="radiogroup">
                        <Text style={styles.subheading}>{t("groups.leave_which")}</Text>
                        {current.map((g) => (
                          <GroupChoice
                            key={g.id}
                            group={g}
                            selected={fromGroupId === g.id}
                            onSelect={() => setFromGroupId(g.id)}
                          />
                        ))}
                      </View>
                    ) : null}

                    <AqaTextField
                      nativeID="groupRequestNote"
                      label={t("groups.note_label")}
                      value={note}
                      onChangeText={(v) => setNote(v.slice(0, MEMBER_GROUP_REQUEST_NOTE_MAX))}
                      multiline
                      style={styles.spacedTop}
                    />
                  </>
                )}
                {/* Next to the buttons it is about: a refused request, or a failed reload. */}
                {error ? <AqaErrorBanner message={error} /> : null}
                {sent && !error ? (
                  <Text style={[styles.body, styles.spacedTop]} accessibilityLiveRegion="polite">
                    {t("groups.sent")}
                  </Text>
                ) : null}
                <View style={styles.spacedTop}>
                  {data.hasPendingRequest ? null : <Text style={styles.subheading}>{t("groups.choose_target")}</Text>}
                  <GroupFinder
                    data={data}
                    busyId={busyId}
                    onAsk={(id) => void sendRequest(id)}
                    onCancel={confirmCancel}
                    disabled={kind === "move" && !fromGroupId}
                  />
                </View>
              </AqaDoubleBezelCard>

              <AqaDoubleBezelCard style={styles.card}>
                <AqaSectionHeader title={t("groups.requests_title")} />
                {data.requests.length === 0 ? (
                  <Text style={[styles.muted, styles.spacedTop]}>{t("groups.no_requests")}</Text>
                ) : (
                  data.requests.map((r) => (
                    <View key={r.id} style={styles.requestRow}>
                      <View style={styles.requestHeader}>
                        <Text style={[styles.groupName, { flex: 1 }]}>{requestTitle(t, r)}</Text>
                        <Text style={[styles.statusText, { color: STATUS_COLOR[r.status] }]}>
                          {t(`groups.status_${r.status}`)}
                        </Text>
                      </View>
                      <Text style={styles.muted}>{t("groups.asked_on", { date: formatDate(r.createdAt) })}</Text>
                      {r.decisionNote ? (
                        <Text style={styles.body}>{t("groups.answer", { note: r.decisionNote })}</Text>
                      ) : null}
                      {r.status === "pending" ? (
                        <AqaIslandButton
                          label={t("groups.cancel_request")}
                          secondary
                          compact
                          onPress={() => confirmCancel(r.id)}
                          style={styles.cancelButton}
                        />
                      ) : null}
                    </View>
                  ))
                )}
              </AqaDoubleBezelCard>
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </AqaAmbientBackground>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: AqaTokens.spacing.md,
    paddingBottom: AqaTokens.spacing.xl,
  },
  card: {
    marginTop: AqaTokens.spacing.md,
  },
  loading: {
    paddingVertical: AqaTokens.spacing.xl,
    alignItems: "center",
  },
  spacedTop: {
    marginTop: AqaTokens.spacing.sm,
  },
  muted: {
    color: aqaColors.textMuted,
    fontSize: AqaTokens.fontSize.label,
    fontFamily: aqaFonts.body,
    lineHeight: 19,
  },
  body: {
    color: aqaColors.textPrimary,
    fontSize: AqaTokens.fontSize.body,
    fontFamily: aqaFonts.body,
    lineHeight: 22,
  },
  subheading: {
    color: aqaColors.textPrimary,
    fontSize: AqaTokens.fontSize.body,
    fontFamily: aqaFonts.bodyBold,
    marginBottom: AqaTokens.spacing.xs,
  },
  groupLine: {
    flexDirection: "row",
    gap: AqaTokens.spacing.xs,
    alignItems: "flex-start",
    marginTop: AqaTokens.spacing.sm,
  },
  groupName: {
    color: aqaColors.textPrimary,
    fontSize: AqaTokens.fontSize.body,
    fontFamily: aqaFonts.bodyBold,
  },
  proposedBox: {
    marginTop: AqaTokens.spacing.md,
    padding: AqaTokens.spacing.sm,
    borderRadius: AqaTokens.radii.md,
    borderWidth: 1,
    borderColor: aqaColors.warning,
    backgroundColor: aqaColors.statusWarningSoft,
  },
  buttonRow: {
    flexDirection: "row",
    gap: AqaTokens.touch.gap,
    marginTop: AqaTokens.spacing.sm,
  },
  choice: {
    flexDirection: "row",
    alignItems: "center",
    gap: AqaTokens.spacing.sm,
    minHeight: AqaTokens.touch.min + 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginBottom: AqaTokens.touch.gap,
    borderRadius: AqaTokens.radii.md,
    borderWidth: 1,
    borderColor: aqaColors.borderSubtle,
    backgroundColor: aqaColors.surfaceSunken,
  },
  choiceSelected: {
    borderColor: aqaColors.borderAccent,
    backgroundColor: aqaColors.surfaceSelected,
  },
  requestRow: {
    marginTop: AqaTokens.spacing.sm,
    paddingTop: AqaTokens.spacing.sm,
    borderTopWidth: 1,
    borderTopColor: aqaColors.borderSubtle,
    gap: 2,
  },
  requestHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: AqaTokens.spacing.xs,
  },
  statusText: {
    fontSize: AqaTokens.fontSize.label,
    fontFamily: aqaFonts.bodyBold,
  },
  cancelButton: {
    alignSelf: "flex-start",
    marginTop: AqaTokens.spacing.xs,
  },
});
