import React, { useCallback, useState } from "react";
import { Image, Pressable, StyleSheet, View, type ImageSourcePropType } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { AqaIslandButton, Txt } from "../../src/components/AqaUi";
import { Card3D } from "../../src/components/Card3D";
import { MoneyCard } from "../../src/components/Money";
import { QrModal } from "../../src/components/QrModal";
import { SwimmerScreen } from "../../src/components/SwimmerScreen";
import { EVENTS_CARD_ART, swimCardArt, tierName } from "../../src/assets/cards";
import type { MemberEventsCard, MemberProgressResponse } from "../../src/contract";
import { formatLongDate } from "../../src/i18n/format";
import { useMemberStore } from "../../src/state/MemberStore";
import { moneyState } from "../../src/state/money";
import { aqaColors } from "../../src/theme/tokens";

// Black reads on every tier's artwork; white does not on the light ones.
const INK = "#000000";

interface WalletCard {
  key: string;
  brand: string;
  /** Shown on the strip when the card is behind. */
  info: string;
  art: { front: ImageSourcePropType; back: ImageSourcePropType };
  holder: string;
  code: string;
  qrDataUrl: string | null;
  events: MemberEventsCard | null;
}

/** The two printed faces, on the turning card. */
function FlipCard({ card, tier, noPlan }: { card: WalletCard; tier: string | undefined; noPlan: string | null }) {
  const { t } = useMemberStore();
  const name = (lines: number) => (
    <>
      <Txt v="heading" color={INK} numberOfLines={lines} maxFontSizeMultiplier={1.1}>
        {card.holder}
      </Txt>
      <Txt v="button" color={INK} maxFontSizeMultiplier={1.1}>
        {card.code}
      </Txt>
    </>
  );
  return (
    <Card3D
      tier={card.events ? undefined : tier}
      label={`${card.brand}, ${card.holder}, ${card.code}`}
      hint={t("cards.flip")}
      front={
        <>
          <Image source={card.art.front} style={styles.art} resizeMode="cover" />
          {card.events ? null : (
            <View style={styles.frontName}>
              <View style={{ flex: 1 }}>{name(1)}</View>
              {noPlan ? (
                <Txt v="label" color="#FFFFFF" style={styles.noPlan} maxFontSizeMultiplier={1.1}>
                  {noPlan}
                </Txt>
              ) : null}
            </View>
          )}
        </>
      }
      back={
        <>
          <Image source={card.art.back} style={styles.art} resizeMode="cover" />
          {card.qrDataUrl ? (
            <Image source={{ uri: card.qrDataUrl }} style={[styles.qr, card.events ? styles.eventsQr : styles.swimQr]} />
          ) : null}
          {card.events ? null : <View style={styles.backName}>{name(2)}</View>}
        </>
      }
    />
  );
}

function SwimDetails({ progress }: { progress: MemberProgressResponse }) {
  const { t } = useMemberStore();
  const router = useRouter();
  const card = progress.card;
  const tier = tierName(card?.tier);
  const hasGroup = progress.groups.length > 0;
  const rows: Array<{ label: string; value: string; color?: string }> = [
    {
      label: t("cards.group"),
      value: hasGroup ? progress.groups.map((g) => g.name).join(", ") : t("cards.to_choose"),
      color: hasGroup ? undefined : aqaColors.warning,
    },
    { label: t("cards.plan"), value: tier ?? t("cards.after_group") },
  ];
  if (progress.subscription) rows.push({ label: t("cards.since"), value: formatLongDate(t, progress.subscription.start, "year") });
  if (card?.validUntil) rows.push({ label: t("cards.valid_until"), value: formatLongDate(t, card.validUntil, "year") });
  // The card above says it with the amounts.
  if (card?.paymentStatus && moneyState(progress) === "none") {
    const paid = card.paymentStatus === "paid";
    rows.push({
      label: t("cards.payment"),
      value: t(paid ? "cards.payment_paid" : card.paymentStatus === "partial" ? "cards.payment_partial" : "cards.payment_unpaid"),
      color: paid ? aqaColors.success : aqaColors.warning,
    });
  }
  return (
    <>
      <MoneyCard progress={progress} />
      <View>
        {rows.map((r) => (
          <View key={r.label} style={styles.detail} accessible accessibilityLabel={`${r.label}: ${r.value}`}>
            <Txt color={aqaColors.textMuted}>{r.label}</Txt>
            <Txt v="name" color={r.color ?? aqaColors.text} style={styles.detailValue}>
              {r.value}
            </Txt>
          </View>
        ))}
      </View>
      {/* A freediver has packs, and Diamond is the longest plan. */}
      {tier && progress.money && card?.tier !== "diamond" && !/apne/i.test(progress.swimmer.category) ? (
        <AqaIslandButton label={t("upgrade.title")} icon="trending-up-outline" secondary onPress={() => router.push("/upgrade")} />
      ) : null}
    </>
  );
}

function EventsDetails({ card }: { card: MemberEventsCard }) {
  const { t } = useMemberStore();
  return (
    <View>
      <View style={styles.credits}>
        <Txt v="hero">{card.balance}</Txt>
        <Txt v="heading" style={{ paddingBottom: 4, flex: 1 }}>
          {t("cards.credits_left")}
        </Txt>
      </View>
      <Txt v="meta" color={aqaColors.textMuted} style={{ paddingBottom: 12 }}>
        {t("cards.family")}
      </Txt>
      {card.history.length === 0 ? <Txt color={aqaColors.textMuted}>{t("cards.no_history")}</Txt> : null}
      {card.history.map((h, i) => (
        <View key={`${h.date}-${i}`} style={styles.move}>
          <View style={{ flex: 1 }}>
            <Txt v="name">{h.label || t("cards.movement")}</Txt>
            <Txt v="meta" color={aqaColors.textMuted}>
              {formatLongDate(t, h.date, "year")}
            </Txt>
          </View>
          {/* Sign first in Arabic too. */}
          <Txt v="stat" style={{ writingDirection: "ltr" }}>
            {`\u200E${h.delta > 0 ? "+" : ""}${h.delta}`}
          </Txt>
        </View>
      ))}
    </View>
  );
}

/** AQA wallet: the swimmer's AQA Swim card and the family's AQA Events card(s), codes usable offline. */
export default function CardsScreen() {
  const { t, eventsCards, eventsCardsError, loadEventsCards } = useMemberStore();
  const [frontKey, setFrontKey] = useState("swim");
  const [showQr, setShowQr] = useState(false);

  // Fetched when the wallet is opened, at most every 2 minutes.
  useFocusEffect(
    useCallback(() => {
      void loadEventsCards();
    }, [loadEventsCards])
  );

  const eventsInFront = Boolean(eventsCards?.some((c) => c.cardCode === frontKey));

  return (
    <SwimmerScreen showPicker={!eventsInFront} onRefresh={() => void loadEventsCards(true)}>
      {(progress) => {
        const wallet: WalletCard[] = [
          {
            key: "swim",
            brand: "AQA Swim",
            info: progress.swimmer.swimId,
            art: swimCardArt(progress.card?.tier),
            holder: progress.swimmer.fullName,
            code: progress.swimmer.swimId,
            qrDataUrl: progress.card?.qrDataUrl ?? null,
            events: null,
          },
          ...(eventsCards ?? []).map((c) => ({
            key: c.cardCode,
            brand: "AQA Events",
            info: t("cards.credits", { count: c.balance }),
            art: EVENTS_CARD_ART,
            holder: c.holderName,
            code: c.cardCode,
            qrDataUrl: c.qrDataUrl,
            events: c,
          })),
        ];
        const front = wallet.find((c) => c.key === frontKey) ?? wallet[0];
        const showLabel = t(front.events ? "cards.show_gate" : "cards.show_coach");
        return (
          <>
            <View>
              {wallet
                .filter((c) => c !== front)
                .map((c) => (
                  <Pressable
                    key={c.key}
                    onPress={() => setFrontKey(c.key)}
                    accessibilityRole="button"
                    accessibilityLabel={`${c.brand}, ${c.info}`}
                    style={styles.behind}
                  >
                    <Image source={c.art.front} style={styles.behindArt} resizeMode="cover" />
                    <View style={styles.strip}>
                      <Txt v="button">{c.brand}</Txt>
                      <Txt v="button" numberOfLines={1} style={{ flexShrink: 1 }}>
                        {c.info}
                      </Txt>
                    </View>
                  </Pressable>
                ))}
              {/* A new card in front starts on its front face. */}
              <FlipCard
                key={`${front.key}-${front.code}`}
                card={front}
                tier={progress.card?.tier}
                noPlan={progress.card?.tier === "unassigned" ? t("cards.no_plan") : null}
              />
            </View>

            {front.qrDataUrl ? (
              <>
                <AqaIslandButton label={showLabel} icon="qr-code-outline" onPress={() => setShowQr(true)} />
                <QrModal
                  visible={showQr}
                  onClose={() => setShowQr(false)}
                  name={front.holder}
                  code={front.code}
                  qrDataUrl={front.qrDataUrl}
                  hint={t(front.events ? "cards.hint_gate" : "cards.hint_coach")}
                />
              </>
            ) : (
              <Txt color={aqaColors.textMuted}>{t("cards.no_qr")}</Txt>
            )}

            {eventsCardsError && (front.events || !eventsCards) && eventsCardsError !== "NETWORK_ERROR" ? (
              <Txt v="meta" color={aqaColors.warning}>
                {t(`errors.${eventsCardsError}`)}
              </Txt>
            ) : eventsCardsError && front.events ? (
              <Txt v="meta" color={aqaColors.warning}>
                {t("cards.offline")}
              </Txt>
            ) : null}

            {front.events ? <EventsDetails card={front.events} /> : <SwimDetails progress={progress} />}
          </>
        );
      }}
    </SwimmerScreen>
  );
}

const styles = StyleSheet.create({
  // Positions are shares of the approved 358 x 210 drawing, so they hold on any screen width.
  art: { position: "absolute", width: "100%", height: "100%" },
  frontName: { position: "absolute", top: "6.5%", left: "4.5%", right: "4%", flexDirection: "row", alignItems: "flex-start", gap: 10 },
  noPlan: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 4, overflow: "hidden", backgroundColor: "#000000" },
  backName: { position: "absolute", top: "31%", left: "36%", right: "4%" },
  qr: { position: "absolute", aspectRatio: 1, borderRadius: 6 },
  swimQr: { left: "5%", top: "30.5%", width: "23.5%" },
  eventsQr: { left: "36%", top: "21.9%", width: "27.9%" },
  // 52 of each card behind stays visible; the rest slides under the next card's round corners.
  behind: {
    height: 64,
    marginBottom: -12,
    marginHorizontal: 10,
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12,
    overflow: "hidden",
  },
  behindArt: { position: "absolute", top: 0, width: "100%", height: 198 },
  strip: {
    height: 52,
    paddingHorizontal: 14,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    backgroundColor: "rgba(0, 0, 0, 0.62)",
  },
  detail: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 16,
    borderBottomWidth: 1,
    borderBottomColor: aqaColors.border,
  },
  detailValue: { flexShrink: 1, paddingVertical: 8 },
  credits: { flexDirection: "row", alignItems: "flex-end", gap: 12, paddingBottom: 12 },
  move: {
    minHeight: 60,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderTopWidth: 1,
    borderTopColor: aqaColors.border,
  },
});
