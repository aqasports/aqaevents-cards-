/**
 * Shared AQA kit for the members app.
 * Copied from coach-mobile/src/components/AqaUi.tsx (redesign branch) so both apps look and
 * behave the same: contrast-checked colours, 48dp touch targets, labels for screen readers,
 * RTL-aware back button. Coach-only components are left out.
 */
import React from "react";
import {
  ActivityIndicator,
  Image,
  ImageBackground,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
  type PressableStateCallbackType,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import {
  AQA_IMAGES,
  AQA_STROKE_BARS,
  getBadgeImageSource,
  getStrokeBarLabel,
} from "../assets/badges";
import type { SupportedLocale } from "../i18n/translations";
import { useMemberStore } from "../state/MemberStore";
import { AqaTokens, aqaColors } from "../theme/tokens";

export type AqaIconName = React.ComponentProps<typeof Ionicons>["name"];

const T = AqaTokens;

/** Pressed feedback that never changes layout bounds: opacity only, plus ripple on Android. */
const pressedOpacity = ({ pressed }: PressableStateCallbackType) =>
  pressed ? { opacity: 0.82 } : null;

/** Expands a small visual control to the 48dp minimum without changing its look. */
function hitSlopFor(visualHeight: number) {
  const pad = Math.max(0, Math.ceil((T.touch.min - visualHeight) / 2));
  return { top: pad, bottom: pad, left: 4, right: 4 };
}

/**
 * Header for stack screens (opened on top of the tabs). Adds the status-bar / notch inset,
 * a 48pt back button that mirrors in Arabic, and a title announced as a heading.
 */
export function AqaScreenHeader({
  title,
  subtitle,
  rightSlot,
  onBack,
}: {
  title: string;
  subtitle?: string;
  rightSlot?: React.ReactNode;
  onBack?: () => void;
}) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t, isRtl } = useMemberStore();

  return (
    <View style={[styles.screenHeader, { paddingTop: insets.top + 8 }]}>
      <Pressable
        onPress={onBack ?? (() => router.back())}
        accessibilityRole="button"
        accessibilityLabel={t("common.back")}
        android_ripple={{ color: aqaColors.rippleLight, borderless: true }}
        style={(state) => [styles.screenHeaderBack, pressedOpacity(state)]}
      >
        <Ionicons
          name={isRtl ? "chevron-forward" : "chevron-back"}
          size={T.icon.lg}
          color={aqaColors.accent}
        />
      </Pressable>
      <View style={{ flex: 1 }}>
        <Text numberOfLines={1} style={styles.screenHeaderTitle} accessibilityRole="header">
          {title}
        </Text>
        {subtitle ? (
          <Text numberOfLines={1} style={styles.screenHeaderSubtitle}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {rightSlot}
    </View>
  );
}

export function AqaAmbientBackground({
  children,
  showOceanImage = true,
}: {
  children: React.ReactNode;
  showOceanImage?: boolean;
}) {
  return (
    <View style={styles.ambientRoot}>
      {showOceanImage ? (
        <ImageBackground
          source={AQA_IMAGES.oceanBg}
          style={StyleSheet.absoluteFill}
          imageStyle={{ opacity: 0.08 }}
          resizeMode="cover"
        />
      ) : null}
      <View style={styles.ambientTopGlow} pointerEvents="none" />
      <View style={styles.ambientBottomGlow} pointerEvents="none" />
      {children}
    </View>
  );
}

export function AqaDoubleBezelCard({
  children,
  style,
  onPress,
  glowEffect = false,
  accentColor,
  padding = 16,
  accessibilityLabel,
  accessibilityHint,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  glowEffect?: boolean;
  accentColor?: string;
  padding?: number;
  accessibilityLabel?: string;
  accessibilityHint?: string;
}) {
  const borderColor = accentColor
    ? `${accentColor}66`
    : glowEffect
    ? "rgba(0, 242, 255, 0.36)"
    : "rgba(255, 255, 255, 0.09)";

  const topSpecularColor = accentColor
    ? `${accentColor}99`
    : glowEffect
    ? "rgba(0, 242, 255, 0.65)"
    : "rgba(255, 255, 255, 0.16)";

  const content = (
    <View
      style={[
        styles.bezelOuter,
        {
          borderColor,
          padding,
        },
        glowEffect && styles.bezelGlowShadow,
        style,
      ]}
    >
      <View
        style={[
          styles.bezelTopHighlight,
          { backgroundColor: topSpecularColor },
        ]}
        pointerEvents="none"
      />
      {children}
    </View>
  );

  if (onPress) {
    return (
      <Pressable
        onPress={onPress}
        style={pressedOpacity}
        android_ripple={{ color: aqaColors.rippleLight, foreground: true }}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={accessibilityHint}
      >
        {content}
      </Pressable>
    );
  }
  return content;
}

export function AqaIslandButton({
  label,
  onPress,
  secondary = false,
  danger = false,
  success = false,
  compact = false,
  loading = false,
  disabled = false,
  style,
  icon,
  accessibilityLabel,
  accessibilityHint,
}: {
  label: string;
  onPress?: () => void;
  secondary?: boolean;
  danger?: boolean;
  success?: boolean;
  compact?: boolean;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  /** Optional leading icon; it is decorative because the label is always visible. */
  icon?: AqaIconName;
  accessibilityLabel?: string;
  accessibilityHint?: string;
}) {
  const bg = danger
    ? aqaColors.danger
    : success
    ? aqaColors.success
    : secondary
    ? aqaColors.surfaceControl
    : aqaColors.primary;

  const border = danger
    ? "rgba(239, 68, 68, 0.55)"
    : success
    ? "rgba(16, 185, 129, 0.55)"
    : secondary
    ? "rgba(56, 189, 248, 0.35)"
    : "rgba(0, 242, 255, 0.45)";

  // Dark text on every filled variant: white fails contrast on all of them.
  const textCol = secondary ? aqaColors.accent : aqaColors.onPrimary;
  const isDisabled = disabled || loading || !onPress;
  const height = compact ? T.touch.compact : T.touch.min;

  return (
    <Pressable
      disabled={isDisabled}
      onPress={onPress}
      hitSlop={compact ? hitSlopFor(height) : undefined}
      android_ripple={{
        color: secondary ? aqaColors.rippleLight : aqaColors.rippleDark,
      }}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      style={(state) => [
        styles.islandBtn,
        {
          backgroundColor: bg,
          borderColor: border,
          minHeight: height,
          paddingHorizontal: compact ? 12 : 18,
          opacity: disabled ? 0.5 : 1,
        },
        !disabled && pressedOpacity(state),
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={textCol} />
      ) : (
        <>
          {icon ? (
            <Ionicons
              name={icon}
              size={compact ? T.icon.sm : T.icon.md}
              color={textCol}
              accessible={false}
              importantForAccessibility="no"
            />
          ) : null}
          <Text
            numberOfLines={1}
            style={[
              styles.islandBtnText,
              {
                color: textCol,
                fontSize: compact ? T.fontSize.label : T.fontSize.body,
              },
            ]}
          >
            {label}
          </Text>
        </>
      )}
    </Pressable>
  );
}

export function AqaSectionHeader({
  eyebrow,
  title,
  subtitle,
  rightSlot,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  rightSlot?: React.ReactNode;
}) {
  return (
    <View style={styles.sectionHeaderRow}>
      <View style={{ flex: 1 }}>
        {eyebrow ? <Text style={styles.sectionEyebrow}>{eyebrow}</Text> : null}
        <Text accessibilityRole="header" style={styles.sectionTitle}>
          {title}
        </Text>
        {subtitle ? <Text style={styles.sectionSubtitle}>{subtitle}</Text> : null}
      </View>
      {rightSlot ? <View style={{ marginStart: 10 }}>{rightSlot}</View> : null}
    </View>
  );
}

export function AqaPulseIndicator({
  color = aqaColors.accent,
  size = 7,
}: {
  color?: string;
  size?: number;
}) {
  // Decorative status dot: always paired with text, so hidden from screen readers.
  return (
    <View
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: color,
        shadowColor: color,
        shadowOpacity: 0.85,
        shadowRadius: 5,
        elevation: 3,
      }}
    />
  );
}

export function LanguageSwitcherPill({ compact = false }: { compact?: boolean }) {
  const { locale, setLocale } = useMemberStore();
  // Spoken name of each language, in that language, so screen readers announce it correctly.
  const langs: Array<{ code: SupportedLocale; label: string; spoken: string }> = [
    { code: "fr", label: "FR", spoken: "Français" },
    { code: "en", label: "EN", spoken: "English" },
    { code: "ar", label: "AR", spoken: "العربية" },
  ];
  const itemHeight = compact ? 28 : 32;

  return (
    <View style={styles.langPillWrap} accessibilityRole="radiogroup">
      {langs.map((item) => {
        const active = locale === item.code;
        return (
          <Pressable
            key={item.code}
            onPress={() => void setLocale(item.code)}
            hitSlop={hitSlopFor(itemHeight)}
            accessibilityRole="radio"
            accessibilityLabel={item.spoken}
            accessibilityState={{ checked: active }}
            style={(state) => [
              styles.langPillItem,
              { minHeight: itemHeight },
              compact && { paddingHorizontal: 8 },
              active && styles.langPillItemActive,
              pressedOpacity(state),
            ]}
          >
            <Text
              style={[
                styles.langPillText,
                active && styles.langPillTextActive,
              ]}
            >
              {item.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function AqaSegmentedControl<T extends string | number>({
  values,
  labels,
  selectedValue,
  onValueChanged,
}: {
  values: readonly T[];
  labels: string[];
  selectedValue: T;
  onValueChanged: (val: T) => void;
}) {
  return (
    <View style={styles.segmentedWrap} accessibilityRole="tablist">
      {values.map((val, idx) => {
        const active = val === selectedValue;
        return (
          <Pressable
            key={String(val)}
            onPress={() => onValueChanged(val)}
            accessibilityRole="tab"
            accessibilityLabel={labels[idx] ?? String(val)}
            accessibilityState={{ selected: active }}
            style={(state) => [
              styles.segmentedItem,
              active && styles.segmentedItemActive,
              pressedOpacity(state),
            ]}
          >
            <Text
              numberOfLines={1}
              style={[styles.segmentedText, active && styles.segmentedTextActive]}
            >
              {labels[idx] ?? String(val)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * Centred icon, title and explanation for a list or screen with nothing to show yet.
 * Read by screen readers as one item so the title and the explanation stay together.
 */
export function AqaEmptyState({
  icon,
  title,
  body,
  accentColor = aqaColors.accent,
}: {
  icon: AqaIconName;
  title: string;
  body: string;
  accentColor?: string;
}) {
  return (
    <View style={styles.emptyWrap} accessible accessibilityLabel={`${title}. ${body}`}>
      <View style={styles.emptyIconRing} importantForAccessibility="no-hide-descendants">
        <Ionicons name={icon} size={T.icon.lg + 8} color={accentColor} />
      </View>
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptyBody}>{body}</Text>
    </View>
  );
}

/**
 * Labelled text input, styled like the coach app's login fields. The visible label is tied to
 * the input for screen readers, and text alignment follows the app direction.
 */
export function AqaTextField({
  label,
  nativeID,
  invalid = false,
  style,
  ref,
  ...inputProps
}: Omit<TextInputProps, "style"> & {
  label: string;
  nativeID: string;
  invalid?: boolean;
  style?: StyleProp<ViewStyle>;
  // React 19 passes ref to function components as a normal prop.
  ref?: React.Ref<React.ComponentRef<typeof TextInput>>;
}) {
  const { isRtl } = useMemberStore();
  return (
    <View style={style}>
      <Text nativeID={`${nativeID}-label`} style={[styles.fieldLabel, isRtl && { textAlign: "right" }]}>
        {label}
      </Text>
      <TextInput
        ref={ref}
        accessibilityLabel={label}
        accessibilityLabelledBy={`${nativeID}-label`}
        placeholderTextColor={aqaColors.textLight}
        {...inputProps}
        style={[styles.input, invalid && styles.inputInvalid, isRtl && { textAlign: "right" }]}
      />
    </View>
  );
}

/**
 * One stroke bar on the AQA 0-200 % scale, read-only: 0-100 % technique, 100-200 % elite.
 * Copied from the coach app's AqaStrokeBar200 without the edit buttons.
 */
export function AqaStrokeBar200({
  barKey,
  value,
  isLastTouched = false,
}: {
  barKey: string;
  value: number;
  isLastTouched?: boolean;
}) {
  const { t, locale } = useMemberStore();
  const def = AQA_STROKE_BARS.find((b) => b.key === barKey) ?? AQA_STROKE_BARS[0];
  const label = getStrokeBarLabel(def, locale);
  const clamped = Math.max(0, Math.min(200, Math.round(value)));
  const isElite = clamped > 100;
  const activeColor = isElite ? aqaColors.warning : aqaColors.accent;
  const techPct = Math.min(100, clamped) / 2; // 0..50% of the 200-bar width
  const elitePct = Math.max(0, clamped - 100) / 2; // 0..50% of the 200-bar width
  const zoneText = isElite ? t("progress.zone_elite") : t("progress.zone_tech");

  return (
    <View
      style={[
        styles.strokeBarBox,
        isLastTouched && {
          borderColor: "rgba(0, 242, 255, 0.42)",
          backgroundColor: "rgba(14, 165, 233, 0.08)",
        },
      ]}
    >
      <View style={styles.strokeBarHeader}>
        <View style={styles.strokeBarTitleRow}>
          <Image
            source={getBadgeImageSource(def.asset)}
            style={styles.strokeMascotImg}
            resizeMode="contain"
            accessible={false}
          />
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
              <Text numberOfLines={1} style={styles.strokeBarTitle}>
                {label}
              </Text>
              {isLastTouched ? (
                <View style={styles.lastTouchedChip}>
                  <Text style={styles.lastTouchedChipText}>{t("progress.bar_recent")}</Text>
                </View>
              ) : null}
            </View>
            <Text style={[styles.strokeBarZoneText, { color: activeColor }]}>{zoneText}</Text>
          </View>
        </View>
        <View
          style={[
            styles.strokePctBadge,
            {
              borderColor: activeColor,
              backgroundColor: isElite ? "rgba(245, 158, 11, 0.16)" : "rgba(0, 242, 255, 0.14)",
            },
          ]}
        >
          <Text style={[styles.strokePctText, { color: activeColor }]}>{clamped}%</Text>
        </View>
      </View>

      <View
        style={styles.trackContainer}
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel={`${label}, ${zoneText}`}
        accessibilityValue={{ min: 0, max: 200, now: clamped, text: `${clamped}%` }}
      >
        <View style={styles.trackBackground}>
          {techPct > 0 ? (
            <View
              style={[
                styles.trackFillTech,
                {
                  width: `${techPct}%`,
                  borderTopRightRadius: elitePct > 0 ? 0 : 999,
                  borderBottomRightRadius: elitePct > 0 ? 0 : 999,
                },
              ]}
            />
          ) : null}
          {elitePct > 0 ? <View style={[styles.trackFillElite, { width: `${elitePct}%` }]} /> : null}
        </View>
        <View style={styles.trackMidDivider} pointerEvents="none" />
      </View>

      <View style={styles.trackLegendRow} importantForAccessibility="no-hide-descendants">
        <Text style={styles.trackLegendMuted}>0%</Text>
        <Text style={styles.trackLegendTeal}>{t("progress.legend_tech_done")}</Text>
        <Text style={styles.trackLegendElite}>{t("progress.legend_elite")}</Text>
      </View>
    </View>
  );
}

/** A number with its label, read as one item by screen readers. */
export function AqaStatTile({
  label,
  value,
  icon,
  accentColor = aqaColors.accent,
  style,
}: {
  label: string;
  value: string;
  icon?: AqaIconName;
  accentColor?: string;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.statTile, style]} accessible accessibilityLabel={`${label}: ${value}`}>
      {icon ? (
        <Ionicons name={icon} size={T.icon.md} color={accentColor} accessible={false} />
      ) : null}
      <Text style={[styles.statValue, { color: accentColor }]} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
      <Text style={styles.statLabel} numberOfLines={2}>
        {label}
      </Text>
    </View>
  );
}

/** Error message announced as soon as it appears. */
export function AqaErrorBanner({ message }: { message: string }) {
  return (
    <View style={styles.errorBanner} accessibilityRole="alert" accessibilityLiveRegion="assertive">
      <Ionicons name="alert-circle" size={T.icon.md} color={aqaColors.dangerText} accessible={false} />
      <Text style={styles.errorBannerText}>{message}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  strokeBarBox: {
    backgroundColor: "#080E1E",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: aqaColors.borderSubtle,
    padding: 13,
  },
  strokeBarHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
  },
  strokeBarTitleRow: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  strokeMascotImg: {
    width: 30,
    height: 30,
  },
  strokeBarTitle: {
    color: aqaColors.textPrimary,
    fontSize: T.fontSize.body,
    fontWeight: "800",
    flexShrink: 1,
  },
  strokeBarZoneText: {
    fontSize: T.fontSize.caption,
    fontWeight: "700",
    marginTop: 2,
  },
  lastTouchedChip: {
    backgroundColor: "rgba(0, 242, 255, 0.16)",
    borderRadius: 999,
    borderWidth: 1,
    borderColor: aqaColors.accent,
    paddingHorizontal: 6,
    paddingVertical: 1.5,
  },
  lastTouchedChipText: {
    color: aqaColors.accent,
    fontSize: T.fontSize.caption,
    fontWeight: "900",
  },
  strokePctBadge: {
    borderRadius: 9,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  strokePctText: {
    fontSize: 14,
    fontWeight: "900",
    fontVariant: ["tabular-nums"],
  },
  trackContainer: {
    marginTop: 10,
    position: "relative",
    justifyContent: "center",
  },
  trackBackground: {
    height: 12,
    borderRadius: 999,
    backgroundColor: "#050914",
    borderWidth: 1,
    borderColor: aqaColors.borderSubtle,
    flexDirection: "row",
    overflow: "hidden",
  },
  trackFillTech: {
    height: "100%",
    backgroundColor: aqaColors.accent,
    borderTopLeftRadius: 999,
    borderBottomLeftRadius: 999,
  },
  trackFillElite: {
    height: "100%",
    backgroundColor: aqaColors.warning,
    borderTopRightRadius: 999,
    borderBottomRightRadius: 999,
  },
  trackMidDivider: {
    position: "absolute",
    left: "50%",
    width: 2,
    height: 16,
    backgroundColor: "rgba(255, 255, 255, 0.75)",
  },
  trackLegendRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 4,
    gap: 6,
  },
  trackLegendMuted: {
    color: aqaColors.textLight,
    fontSize: T.fontSize.caption,
    fontWeight: "700",
  },
  trackLegendTeal: {
    color: aqaColors.accent,
    fontSize: T.fontSize.caption,
    fontWeight: "700",
    flexShrink: 1,
    textAlign: "center",
  },
  trackLegendElite: {
    color: aqaColors.warning,
    fontSize: T.fontSize.caption,
    fontWeight: "700",
  },
  statTile: {
    flex: 1,
    minWidth: 140,
    backgroundColor: aqaColors.surfaceSunken,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: aqaColors.borderSubtle,
    padding: 12,
    gap: 4,
  },
  statValue: {
    fontSize: T.fontSize.headline,
    fontWeight: "900",
    fontVariant: ["tabular-nums"],
  },
  statLabel: {
    color: aqaColors.textMuted,
    fontSize: T.fontSize.label,
    fontWeight: "600",
  },
  fieldLabel: {
    color: aqaColors.textMuted,
    fontSize: T.fontSize.caption,
    fontWeight: "800",
    letterSpacing: 0.7,
    marginBottom: 7,
  },
  input: {
    backgroundColor: "#060B16",
    borderRadius: 12,
    borderWidth: 1,
    borderColor: aqaColors.borderSubtle,
    color: aqaColors.textPrimary,
    paddingHorizontal: 14,
    minHeight: T.touch.min + 2,
    fontSize: T.fontSize.bodyLarge,
  },
  inputInvalid: {
    borderColor: "rgba(248, 113, 113, 0.7)",
  },
  errorBanner: {
    marginTop: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: aqaColors.statusDangerSoft,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "rgba(239, 68, 68, 0.45)",
    padding: 12,
  },
  errorBannerText: {
    flex: 1,
    color: aqaColors.dangerText,
    fontSize: T.fontSize.body,
    fontWeight: "700",
    lineHeight: 20,
  },
  ambientRoot: {
    flex: 1,
    backgroundColor: aqaColors.background,
  },
  ambientTopGlow: {
    position: "absolute",
    top: -120,
    right: -80,
    width: 280,
    height: 280,
    borderRadius: 140,
    backgroundColor: "rgba(0, 242, 255, 0.06)",
  },
  ambientBottomGlow: {
    position: "absolute",
    bottom: -140,
    left: -90,
    width: 300,
    height: 300,
    borderRadius: 150,
    backgroundColor: "rgba(14, 165, 233, 0.06)",
  },
  bezelOuter: {
    backgroundColor: aqaColors.surfaceRaised,
    borderRadius: 18,
    borderWidth: 1,
    overflow: "hidden",
    position: "relative",
  },
  bezelGlowShadow: {
    shadowColor: aqaColors.accent,
    shadowOpacity: 0.16,
    shadowRadius: 14,
    elevation: 4,
  },
  bezelTopHighlight: {
    position: "absolute",
    top: 0,
    left: 20,
    right: 20,
    height: 1.5,
    borderRadius: 2,
  },
  islandBtn: {
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 8,
  },
  islandBtnText: {
    fontWeight: "800",
    letterSpacing: 0.3,
  },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  sectionEyebrow: {
    color: aqaColors.accent,
    fontSize: T.fontSize.caption,
    fontWeight: "800",
    letterSpacing: 1,
    textTransform: "uppercase",
    marginBottom: 2,
  },
  sectionTitle: {
    color: aqaColors.textPrimary,
    fontSize: T.fontSize.title,
    fontWeight: "800",
    letterSpacing: -0.2,
  },
  sectionSubtitle: {
    color: aqaColors.textMuted,
    fontSize: T.fontSize.label,
    marginTop: 2,
  },
  langPillWrap: {
    flexDirection: "row",
    backgroundColor: aqaColors.surfaceSunken,
    borderRadius: 10,
    padding: 2,
    borderWidth: 1,
    borderColor: aqaColors.borderSubtle,
  },
  langPillItem: {
    paddingHorizontal: 9,
    paddingVertical: 0,
    borderRadius: 8,
    justifyContent: "center",
  },
  langPillItemActive: {
    backgroundColor: "rgba(14, 165, 233, 0.24)",
  },
  langPillText: {
    color: aqaColors.textMuted,
    fontSize: T.fontSize.caption,
    fontWeight: "800",
  },
  langPillTextActive: {
    color: aqaColors.accent,
  },
  segmentedWrap: {
    flexDirection: "row",
    backgroundColor: aqaColors.surfaceSunken,
    borderRadius: 14,
    padding: 4,
    borderWidth: 1,
    borderColor: aqaColors.borderSubtle,
    gap: 4,
  },
  segmentedItem: {
    flex: 1,
    paddingVertical: 9,
    paddingHorizontal: 8,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 44,
  },
  segmentedItemActive: {
    backgroundColor: aqaColors.surfaceSelected,
    borderWidth: 1,
    borderColor: aqaColors.borderAccent,
  },
  segmentedText: {
    color: aqaColors.textMuted,
    fontSize: T.fontSize.label,
    fontWeight: "700",
  },
  segmentedTextActive: {
    color: aqaColors.accent,
    fontWeight: "800",
  },
  emptyWrap: {
    alignItems: "center",
    paddingVertical: T.spacing.lg,
    paddingHorizontal: T.spacing.md,
    gap: T.spacing.sm,
  },
  emptyIconRing: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: aqaColors.accentTint,
    borderWidth: 1,
    borderColor: aqaColors.borderAccent,
    marginBottom: T.spacing.xs,
  },
  emptyTitle: {
    color: aqaColors.textPrimary,
    fontSize: T.fontSize.title,
    fontWeight: "800",
    textAlign: "center",
  },
  emptyBody: {
    color: aqaColors.textMuted,
    fontSize: T.fontSize.body,
    lineHeight: 22,
    textAlign: "center",
    maxWidth: 340,
  },
  screenHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "#060B16",
    borderBottomWidth: 1,
    borderBottomColor: aqaColors.borderSubtle,
    paddingHorizontal: 12,
    paddingBottom: 10,
  },
  screenHeaderBack: {
    width: T.touch.min,
    height: T.touch.min,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: aqaColors.borderSubtle,
    backgroundColor: aqaColors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  screenHeaderTitle: {
    color: aqaColors.textPrimary,
    fontSize: T.fontSize.title,
    fontWeight: "800",
  },
  screenHeaderSubtitle: {
    color: aqaColors.textMuted,
    fontSize: T.fontSize.label,
    marginTop: 2,
  },
});
