import type { TextStyle } from "react-native";

/**
 * AQA Members design tokens, same look as the coach app: AQA cyan on true black, sharp geometry,
 * Barlow Condensed for titles and numbers, Barlow for text, Cairo for Arabic.
 *
 * Colour has a job: cyan is the primary action or the current selection, green / red are present /
 * absent, amber needs attention. Filled controls carry black `onPrimary` text (white fails contrast).
 */
export const aqaColors = {
  background: "#000000",
  // App shell bars (top bar, tab bar, stack headers).
  shell: "#000000",
  surface: "#0E1218",
  surfaceSecondary: "#171D26",
  // Layered dark surfaces, from lowest to highest elevation.
  surfaceSunken: "#0E1218",
  surfaceRaised: "#0E1218",
  surfaceControl: "#171D26",
  surfaceSelected: "#06303A",
  border: "#232B36",
  borderSubtle: "#232B36",
  borderStrong: "#47525F",
  borderAccent: "#00C8E6",
  primary: "#00C8E6",
  primaryHover: "#33D6EE",
  primaryPressed: "#00A9C2",
  onPrimary: "#000000",
  accent: "#00C8E6",
  accentGlow: "rgba(0, 200, 230, 0.18)",
  accentTint: "rgba(0, 200, 230, 0.12)",
  rippleLight: "rgba(255, 255, 255, 0.10)",
  rippleDark: "rgba(0, 0, 0, 0.18)",
  text: "#F5F7FA",
  textPrimary: "#F5F7FA",
  textLight: "#A3AFBF",
  muted: "#A3AFBF",
  textMuted: "#A3AFBF",
  mutedLight: "#A3AFBF",
  textMutedLight: "#A3AFBF",
  success: "#1FC98B",
  statusSuccess: "#1FC98B",
  statusSuccessSoft: "rgba(16, 185, 129, 0.14)",
  warning: "#F7B03C",
  statusWarning: "#F7B03C",
  statusWarningSoft: "#2B1F08",
  danger: "#F26D6D",
  dangerText: "#F26D6D",
  statusDanger: "#F26D6D",
  statusDangerSoft: "#2E1013",
  info: "#38BDF8",
  statusInfo: "#38BDF8",
  statusInfoSoft: "rgba(56, 189, 248, 0.14)",
} as const;

/**
 * Font family names registered by app/_layout.tsx (useFonts). With a custom family, set the
 * weight through the family name, not `fontWeight`: Android would otherwise fall back to the
 * system font. Barlow has no Arabic glyphs: new text goes through `aqaType`, which picks Cairo.
 */
export const aqaFonts = {
  display: "BarlowCondensed_700Bold",
  displayHeavy: "BarlowCondensed_800ExtraBold",
  displaySemi: "BarlowCondensed_600SemiBold",
  body: "Barlow_400Regular",
  bodyMedium: "Barlow_500Medium",
  bodySemi: "Barlow_600SemiBold",
  bodyBold: "Barlow_700Bold",
} as const;

export const AqaTokens = {
  colors: aqaColors,
  fonts: aqaFonts,
  // Sharp, athletic geometry: no bubbly corners.
  radii: {
    xs: 2,
    sm: 4,
    md: 8,
    lg: 12,
    pill: 999,
  },
  spacing: {
    xxs: 4,
    xs: 8,
    sm: 12,
    md: 16,
    lg: 24,
    xl: 32,
  },
  // Type scale: nothing below 12 so labels stay readable at the pool side.
  fontSize: {
    caption: 12,
    label: 13,
    body: 15,
    bodyLarge: 16,
    title: 18,
    headline: 22,
    display: 28,
    hero: 40,
    stat: 34,
  },
  // Upper-case condensed labels read better with a little tracking.
  letterSpacing: {
    label: 1.2,
    title: 0.6,
  },
  // 48 meets Android 48dp and iOS 44pt. Smaller visuals add hitSlop to reach it.
  touch: {
    min: 48,
    compact: 40,
    button: 52,
    gap: 8,
  },
  icon: {
    sm: 16,
    md: 20,
    lg: 24,
  },
  // Durations in ms; skip animation entirely when reduce motion is on.
  motion: {
    press: 100,
    fast: 150,
    base: 220,
    slow: 300,
  },
  typography: {
    fontUi: "Barlow",
    fontDisplay: "Barlow Condensed",
    baseSize: 15,
    lineHeight: 22,
  },
} as const;

/** Arabic font files, loaded with Barlow in app/_layout.tsx. The key is the family name used below. */
export const AQA_ARABIC_FONT_FILES = {
  Cairo_400Regular: require("../../assets/fonts/Cairo_400Regular.ttf"),
  Cairo_600SemiBold: require("../../assets/fonts/Cairo_600SemiBold.ttf"),
  Cairo_700Bold: require("../../assets/fonts/Cairo_700Bold.ttf"),
  Cairo_800ExtraBold: require("../../assets/fonts/Cairo_800ExtraBold.ttf"),
};

// Same text roles as coach-mobile/src/theme/tokens.ts.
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
