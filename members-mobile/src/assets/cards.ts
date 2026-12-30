import type { ImageSourcePropType } from "react-native";

type CardArt = { front: ImageSourcePropType; back: ImageSourcePropType };

const STARTER: CardArt = {
  front: require("../../assets/images/cards/starter_front.webp"),
  back: require("../../assets/images/cards/starter_back.webp"),
};
const SILVER_FRONT = require("../../assets/images/cards/silver_front.webp") as ImageSourcePropType;

// Same artwork per tier as the public card page (getCardTier in src/lib/swim-pricing.ts).
const SWIM: Record<string, CardArt> = {
  silver: { front: SILVER_FRONT, back: require("../../assets/images/cards/silver_back.webp") },
  gold: {
    front: require("../../assets/images/cards/gold_front.webp"),
    back: require("../../assets/images/cards/gold_back.webp"),
  },
  diamond: {
    front: require("../../assets/images/cards/diamond_front.webp"),
    back: require("../../assets/images/cards/diamond_back.webp"),
  },
  // The website shows the silver front for emerald too: no emerald front exists.
  emerald: { front: SILVER_FRONT, back: require("../../assets/images/cards/emerald_back.webp") },
};

export const EVENTS_CARD_ART: CardArt = {
  front: require("../../assets/images/cards/events_front.webp"),
  back: require("../../assets/images/cards/events_back.webp"),
};

/** Unknown and unassigned tiers use the starter card. */
export function swimCardArt(tier: string | undefined): CardArt {
  return SWIM[tier ?? ""] ?? STARTER;
}

/** "gold" -> "Gold"; null without a plan. */
export function tierName(tier: string | undefined): string | null {
  return !tier || tier === "unassigned" ? null : tier.charAt(0).toUpperCase() + tier.slice(1);
}
