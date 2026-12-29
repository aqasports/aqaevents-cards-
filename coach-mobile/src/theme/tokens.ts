import type { TextStyle } from "react-native";

/**
 * AQA Coaches design tokens. Same family as the members app: AQA cyan on true black, sharp
 * geometry, Barlow Condensed for titles and numbers, Barlow for text, Cairo for Arabic.
 *
 * Colour has a job: cyan is the primary action or the current selection, green / red are present /
 * absent, amber needs attention. Nothing else is coloured, and nothing glows.
 *
 * Contrast (WCAG 2.x): textMuted is 8.6:1 on background and 7.4:1 on surfaceControl. Filled
 * controls carry black `onPrimary` text (white fails on every fill).
 */
export const aqaColors = {
  background: "#000000",
  surface: "#0E1218",
  surfaceControl: "#171D26",
  surfaceSelected: "#06303A",
  border: "#232B36",
  borderStrong: "#47525F",
  primary: "#00C8E6",
  onPrimary: "#000000",
  rippleLight: "rgba(255, 255, 255, 0.12)",
  rippleDark: "rgba(0, 0, 0, 0.18)",
  text: "#F5F7FA",
  textMuted: "#A3AFBF",
  success: "#1FC98B",
  warning: "#F7B03C",
  warningSoft: "#2B1F08",
  danger: "#F26D6D",
  dangerSoft: "#2E1013",
  /** Light disc behind the dark elephant mascot, which disappears on black. */
  mascotDisc: "#DDE6EC",
} as const;

export const AqaTokens = {
  colors: aqaColors,
  radii: { sm: 4, md: 8, pill: 999 },
  spacing: { xxs: 4, xs: 8, sm: 12, md: 16, lg: 24, xl: 32 },
  // 48 meets Android 48dp and iOS 44pt.
  touch: { min: 48, button: 52 },
  icon: { sm: 16, md: 20, lg: 24 },
} as const;

/** Files loaded once in app/_layout.tsx. The key is the family name used below. */
export const AQA_FONT_FILES = {
  Barlow_400Regular: require("../../assets/fonts/Barlow_400Regular.ttf"),
  Barlow_500Medium: require("../../assets/fonts/Barlow_500Medium.ttf"),
  Barlow_600SemiBold: require("../../assets/fonts/Barlow_600SemiBold.ttf"),
  BarlowCondensed_600SemiBold: require("../../assets/fonts/BarlowCondensed_600SemiBold.ttf"),
  BarlowCondensed_700Bold: require("../../assets/fonts/BarlowCondensed_700Bold.ttf"),
  BarlowCondensed_800ExtraBold: require("../../assets/fonts/BarlowCondensed_800ExtraBold.ttf"),
  Cairo_400Regular: require("../../assets/fonts/Cairo_400Regular.ttf"),
  Cairo_600SemiBold: require("../../assets/fonts/Cairo_600SemiBold.ttf"),
  Cairo_700Bold: require("../../assets/fonts/Cairo_700Bold.ttf"),
  Cairo_800ExtraBold: require("../../assets/fonts/Cairo_800ExtraBold.ttf"),
};

const latin = {
  hero: { fontFamily: "BarlowCondensed_800ExtraBold", fontSize: 56, lineHeight: 56 },
  screen: { fontFamily: "BarlowCondensed_800ExtraBold", fontSize: 30, lineHeight: 34, textTransform: "uppercase" },
  heading: { fontFamily: "BarlowCondensed_700Bold", fontSize: 22, lineHeight: 26 },
  stat: { fontFamily: "BarlowCondensed_700Bold", fontSize: 26, lineHeight: 28 },
  button: { fontFamily: "BarlowCondensed_700Bold", fontSize: 18, lineHeight: 22 },
  label: { fontFamily: "BarlowCondensed_600SemiBold", fontSize: 15, lineHeight: 19 },
  tiny: { fontFamily: "BarlowCondensed_600SemiBold", fontSize: 13, lineHeight: 16 },
  name: { fontFamily: "Barlow_600SemiBold", fontSize: 17, lineHeight: 22 },
  strong: { fontFamily: "Barlow_600SemiBold", fontSize: 15, lineHeight: 21 },
  body: { fontFamily: "Barlow_400Regular", fontSize: 15, lineHeight: 22 },
  meta: { fontFamily: "Barlow_500Medium", fontSize: 14, lineHeight: 19 },
} satisfies Record<string, TextStyle>;

export type AqaTextRole = keyof typeof latin;

/** Arabic needs its own family, a taller line and a smaller size to match Latin visually. */
const arabic: Record<AqaTextRole, TextStyle> = {
  hero: { fontFamily: "Cairo_800ExtraBold", fontSize: 46, lineHeight: 64 },
  screen: { fontFamily: "Cairo_800ExtraBold", fontSize: 24, lineHeight: 38 },
  heading: { fontFamily: "Cairo_700Bold", fontSize: 18, lineHeight: 30 },
  stat: { fontFamily: "Cairo_700Bold", fontSize: 21, lineHeight: 32 },
  button: { fontFamily: "Cairo_700Bold", fontSize: 15, lineHeight: 26 },
  label: { fontFamily: "Cairo_600SemiBold", fontSize: 13, lineHeight: 22 },
  tiny: { fontFamily: "Cairo_600SemiBold", fontSize: 12, lineHeight: 19 },
  name: { fontFamily: "Cairo_600SemiBold", fontSize: 15, lineHeight: 26 },
  strong: { fontFamily: "Cairo_600SemiBold", fontSize: 14, lineHeight: 24 },
  body: { fontFamily: "Cairo_400Regular", fontSize: 14, lineHeight: 25 },
  meta: { fontFamily: "Cairo_400Regular", fontSize: 13, lineHeight: 22 },
};

export function aqaType(role: AqaTextRole, isRtl: boolean): TextStyle {
  return isRtl ? arabic[role] : latin[role];
}
