import React from "react";
import { StyleSheet, View } from "react-native";
import { Txt } from "./AqaUi";
import { FillBar } from "./motion";
import type { MemberDetails, MemberProgressResponse } from "../contract";
import { formatLongDate } from "../i18n/format";
import { useMemberStore } from "../state/MemberStore";
import { aqaColors } from "../theme/tokens";

function Tiles({ title, note, tiles, children }: { title: string; note?: string; tiles: Array<[string, string]>; children?: React.ReactNode }) {
  return (
    <View style={{ gap: 12 }}>
      <View>
        <Txt v="heading" accessibilityRole="header">
          {title}
        </Txt>
        {note ? (
          <Txt v="meta" color={aqaColors.textMuted}>
            {note}
          </Txt>
        ) : null}
      </View>
      <View style={styles.tiles}>
        {tiles.map(([label, value]) => (
          <View key={label} style={styles.tile} accessible accessibilityLabel={`${label}: ${value}`}>
            <Txt v="stat" numberOfLines={1} adjustsFontSizeToFit>
              {value}
            </Txt>
            <Txt v="meta" color={aqaColors.textMuted}>
              {label}
            </Txt>
          </View>
        ))}
      </View>
      {children}
    </View>
  );
}

/** Teammates, freediving and a child's physical check: each part shows only when the club has it. */
export function ClientDetails({ details, records }: { details: MemberDetails; records: MemberProgressResponse["records"] }) {
  const { t, isRtl } = useMemberStore();
  const { freediving: dive, physical } = details;
  const comma = isRtl ? "، " : ", ";
  const seconds = (value: number) => t("unit.seconds", { value });
  const tile = (key: string, value: string | null): Array<[string, string]> => (value === null ? [] : [[t(key), value]]);
  const teams = details.teammates.filter((g) => g.names.length > 0);
  return (
    <>
      {dive ? (
        <Tiles
          title={t("dive.title")}
          note={dive.hasFins ? t("dive.fins") : undefined}
          tiles={[
            ...tile("dive.remaining", dive.sessionsTotal > 0 ? String(dive.sessionsRemaining) : null),
            ...tile("dive.attended", String(dive.sessionsAttended)),
            // Already with the records above when a coach noted them in a review.
            ...tile("progress.record_static", dive.staticSeconds === null || records.apneaStaticSec !== null ? null : seconds(dive.staticSeconds)),
            ...tile("progress.record_dynamic", dive.dynamicMeters === null || records.apneaDynamicMeters !== null ? null : t("unit.meters", { value: dive.dynamicMeters })),
          ]}
        >
          {dive.staticSeconds === null ? null : (
            <View style={{ gap: 6 }}>
              <FillBar ratio={Math.min(1, dive.staticGoalPercent / 100)} color={aqaColors.primary} />
              <Txt v="meta" color={aqaColors.textMuted}>
                {t("dive.goal", { goal: dive.staticGoalSeconds, percent: Math.round(dive.staticGoalPercent) })}
              </Txt>
            </View>
          )}
        </Tiles>
      ) : null}

      {physical ? (
        <Tiles
          title={t("body.title")}
          note={formatLongDate(t, physical.date, "year")}
          tiles={[
            [t("body.score"), `${Math.round(physical.score)}/100`],
            ...tile("body.height", physical.heightCm === null ? null : t("unit.cm", { value: physical.heightCm })),
            ...tile("body.weight", physical.weightKg === null ? null : t("unit.kg", { value: physical.weightKg })),
            ...tile("body.grown", physical.grownCm === null || physical.grownCm <= 0 ? null : t("unit.cm", { value: physical.grownCm })),
            ...tile("body.balance", physical.balanceSec === null ? null : seconds(physical.balanceSec)),
            ...tile("body.core", physical.coreSec === null ? null : seconds(physical.coreSec)),
          ]}
        >
          {physical.advice ? (
            <View style={styles.advice}>
              <Txt v="label" color={aqaColors.textMuted}>
                {t("body.advice")}
              </Txt>
              <Txt selectable>{physical.advice}</Txt>
            </View>
          ) : null}
          {physical.nextCheckupDate ? (
            <Txt v="meta" color={aqaColors.textMuted}>
              {t("body.next", { date: formatLongDate(t, physical.nextCheckupDate, "year") })}
            </Txt>
          ) : null}
        </Tiles>
      ) : null}

      {teams.map((g) => (
        <View key={g.groupId} style={{ gap: 4 }}>
          <Txt v="heading" accessibilityRole="header">
            {t("team.title", { count: g.names.length })}
          </Txt>
          <Txt v="meta" color={aqaColors.textMuted}>
            {g.groupName}
          </Txt>
          <Txt>{g.names.join(comma)}</Txt>
        </View>
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  tiles: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  tile: { flexGrow: 1, flexBasis: "30%", gap: 2, padding: 12, borderRadius: 8, backgroundColor: aqaColors.surface },
  advice: { gap: 4, padding: 14, borderRadius: 8, backgroundColor: aqaColors.surface },
});
