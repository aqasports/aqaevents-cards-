import React, { useCallback, useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import { AqaIslandButton, Txt } from "./AqaUi";
import { MemberApiError, memberApiClient } from "../api/client";
import {
  MEMBER_WEEK_DAYS,
  type MemberGroupRequestCreate,
  type MemberGroupsResponse,
  type MemberWeekDay,
} from "../contract";
import { ask as askFirst } from "../social";
import { useMemberStore } from "../state/MemberStore";
import { slotOrder } from "../state/sessions";
import { aqaColors } from "../theme/tokens";

/** Groups, open places and requests of one swimmer (null: nothing to load). Kept in memory only. */
export function useGroups(swimmerId: string | null) {
  const { t, groupsVersion } = useMemberStore();
  const [loaded, setLoaded] = useState<{ swimmerId: string; data: MemberGroupsResponse } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Group being asked for, or request being cancelled. */
  const [busyId, setBusyId] = useState<string | null>(null);
  const currentRef = useRef(swimmerId);
  useEffect(() => {
    currentRef.current = swimmerId;
  }, [swimmerId]);

  const errorText = useCallback(
    (err: unknown) => t(`errors.${err instanceof MemberApiError ? err.code : "SERVER_ERROR"}`),
    [t]
  );

  const load = useCallback(async () => {
    if (!swimmerId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await memberApiClient.getGroups(swimmerId);
      if (currentRef.current === swimmerId) setLoaded({ swimmerId, data });
    } catch (err) {
      if (currentRef.current === swimmerId) setError(errorText(err));
    } finally {
      if (currentRef.current === swimmerId) setLoading(false);
    }
  }, [swimmerId, errorText]);

  useEffect(() => {
    void load();
  }, [load, groupsVersion]);

  /** Runs a change, then reloads. Resolves to true when the server accepted it. */
  const change = useCallback(
    async (id: string, action: () => Promise<void>) => {
      setBusyId(id);
      setError(null);
      try {
        await action();
      } catch (err) {
        setError(errorText(err));
        return false;
      } finally {
        setBusyId(null);
      }
      await load();
      return true;
    },
    [errorText, load]
  );

  /** Asks the member to confirm, then sends the request. Resolves to false when they say no. */
  const ask = useCallback(
    async (input: MemberGroupRequestCreate) => {
      if (!swimmerId) return false;
      const group = loaded?.data.options.find((g) => g.id === input.toGroupId);
      const yes = await askFirst({
        title: t("common.send_question"),
        body: [t(input.kind === "move" ? "groups.kind_move" : "groups.kind_add"), group?.name].filter(Boolean).join("\n"),
        confirm: t("chat.send"),
      });
      return yes && change(input.toGroupId, () => memberApiClient.createGroupRequest(swimmerId, input));
    },
    [change, loaded, swimmerId, t]
  );
  const cancel = useCallback(
    (requestId: string) => change(requestId, () => memberApiClient.cancelGroupRequest(requestId)),
    [change]
  );

  // Never the previous swimmer's groups while the new ones load.
  const data = loaded && loaded.swimmerId === swimmerId ? loaded.data : null;
  return { data, loading, error, busyId, load, ask, cancel };
}

/** Day filter, then one card per group with every session, its places and one button. */
export function GroupFinder({
  data,
  busyId,
  onAsk,
  onCancel,
  disabled = false,
}: {
  data: MemberGroupsResponse;
  busyId: string | null;
  onAsk: (groupId: string) => void;
  onCancel: (requestId: string) => void;
  disabled?: boolean;
}) {
  const { t } = useMemberStore();
  const [day, setDay] = useState<MemberWeekDay | null>(null);

  const days = MEMBER_WEEK_DAYS.filter((d) => data.options.some((g) => g.slots.some((s) => s.day === d)));
  const shownDay = day && days.includes(day) ? day : null;
  const pending = data.requests.find((r) => r.status === "pending");
  const groups = data.options
    .filter((g) => !shownDay || g.id === pending?.toGroupId || g.slots.some((s) => s.day === shownDay))
    .sort(
      (a, b) =>
        Number(b.placesLeft > 0) - Number(a.placesLeft > 0) ||
        slotOrder(a.slots, shownDay).localeCompare(slotOrder(b.slots, shownDay))
    );

  const cancelButton = (requestId: string) => (
    <AqaIslandButton
      label={t("groups.cancel_short")}
      accessibilityLabel={t("groups.cancel_request")}
      secondary
      loading={busyId === requestId}
      onPress={() => onCancel(requestId)}
      style={styles.button}
    />
  );

  return (
    <View style={{ gap: 12 }}>
      {/* The group asked for is no longer offered (archived, other category): still cancellable. */}
      {pending && !data.options.some((g) => g.id === pending.toGroupId) ? (
        <View style={[styles.card, styles.on]}>
          <View style={{ flex: 1, gap: 3 }}>
            <Txt v="name">{pending.toGroupName}</Txt>
            <Txt v="label" color={aqaColors.warning}>
              {t("groups.asked")}
            </Txt>
          </View>
          {cancelButton(pending.id)}
        </View>
      ) : null}
      {data.options.length === 0 ? <Txt color={aqaColors.textMuted}>{t("groups.no_options")}</Txt> : null}
      {days.length > 1 ? (
        <View style={styles.days} accessibilityRole="radiogroup">
          {[null, ...days].map((d) => {
            const on = d === shownDay;
            return (
              <Pressable
                key={d ?? "all"}
                onPress={() => setDay(d)}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                style={[styles.day, on && styles.on]}
              >
                <Txt v="label">{d ? t(`days.${d}`) : t("groups.all_days")}</Txt>
              </Pressable>
            );
          })}
        </View>
      ) : null}
      {groups.map((g) => {
        const asked = pending?.toGroupId === g.id;
        const open = g.placesLeft > 0;
        return (
          <View key={g.id} style={[styles.card, asked && styles.on]}>
            <View style={{ flex: 1, gap: 3 }}>
              <Txt v="name">{g.name}</Txt>
              <Txt v="label" color={open && !asked ? aqaColors.success : aqaColors.warning}>
                {asked ? t("groups.asked") : open ? t(g.placesLeft === 1 ? "groups.place_left" : "groups.places_left", { count: g.placesLeft }) : t("groups.full")}
              </Txt>
              {g.slots.map((s, i) => (
                <View key={`${s.day}-${s.time}-${i}`} style={styles.slot}>
                  {s.day ? (
                    <Txt v="button" style={{ minWidth: 78 }}>
                      {t(`days.${s.day}`)}
                    </Txt>
                  ) : null}
                  <Txt v="button">{s.time}</Txt>
                </View>
              ))}
              <Txt v="meta" color={aqaColors.textMuted}>
                {[...new Set(g.slots.map((s) => s.location).filter(Boolean))].join(", ")}
              </Txt>
            </View>
            {asked ? (
              cancelButton(pending.id)
            ) : (
              <AqaIslandButton
                label={t("groups.ask")}
                accessibilityLabel={`${t("groups.ask")} ${g.name}`}
                loading={busyId === g.id}
                // One request at a time: the server refuses a second one.
                disabled={disabled || data.hasPendingRequest || (busyId !== null && busyId !== g.id)}
                onPress={() => onAsk(g.id)}
                style={styles.button}
              />
            )}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  days: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  day: {
    flexGrow: 1,
    minHeight: 48,
    paddingHorizontal: 12,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 8,
    borderWidth: 1,
    borderColor: aqaColors.border,
    backgroundColor: aqaColors.surface,
  },
  on: { borderColor: aqaColors.primary, backgroundColor: aqaColors.surfaceSelected },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: aqaColors.border,
    backgroundColor: aqaColors.surface,
  },
  slot: { flexDirection: "row", gap: 8 },
  button: { minWidth: 92, paddingHorizontal: 12 },
});
