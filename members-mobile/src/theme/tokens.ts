/**
 * AQA Members "Scoreboard" design tokens: AQA cyan on true black, sharp geometry,
 * Barlow Condensed for headings and numbers, Barlow for body text.
 * Source of truth for the look: members-mobile/.superdesign/design-system.md.
 *
 * Contrast (WCAG 2.x, against background #000000 and surface #0B0F17):
 * - textPrimary 17.9:1, textMuted (#9AA6B8) 7.8:1, textLight (#8592A6) 6.1:1 (5.7:1 on controls).
 * - Filled buttons use black `onPrimary` text: 10.4:1 on cyan #00C8E6, 8.3:1 on success.
 *   White text on these fills fails (1.9:1 to 2.4:1), so never use it there.
 */
export const aqaColors = {
  background: "#000000",
  // App shell bars (top bar, tab bar, stack headers).
  shell: "#05070B",
  surface: "#0B0F17",
  surfaceSecondary: "#111723",
  // Layered dark surfaces, from lowest to highest elevation.
  surfaceSunken: "#07090E",
  surfaceRaised: "#0B0F17",
  surfaceControl: "#111723",
  surfaceSelected: "#082A31",
  border: "rgba(255, 255, 255, 0.08)",
  borderSubtle: "rgba(255, 255, 255, 0.08)",
  borderStrong: "rgba(255, 255, 255, 0.16)",
  borderAccent: "rgba(0, 200, 230, 0.45)",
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
  textLight: "#8592A6",
  muted: "#9AA6B8",
  textMuted: "#9AA6B8",
  mutedLight: "#8592A6",
  textMutedLight: "#8592A6",
  success: "#10B981",
  statusSuccess: "#10B981",
  statusSuccessSoft: "rgba(16, 185, 129, 0.14)",
  warning: "#F5A524",
  statusWarning: "#F5A524",
  statusWarningSoft: "rgba(245, 165, 36, 0.14)",
  danger: "#EF4444",
  // Red text on dark surfaces (#EF4444 is under 4.5:1 on raised surfaces).
  dangerText: "#F87171",
  statusDanger: "#EF4444",
  statusDangerSoft: "rgba(239, 68, 68, 0.14)",
  info: "#38BDF8",
  statusInfo: "#38BDF8",
  statusInfoSoft: "rgba(56, 189, 248, 0.14)",
} as const;

/**
 * Font family names registered by app/_layout.tsx (useFonts). With a custom family, set the
 * weight through the family name, not `fontWeight`: Android would otherwise fall back to the
 * system font. Barlow has no Arabic glyphs; Android falls back to the system Arabic font per glyph.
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
