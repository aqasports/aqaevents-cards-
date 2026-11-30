/**
 * Shared AQA kit for the members app, "Scoreboard" look (see .superdesign/design-system.md):
 * AQA cyan on true black, sharp 4-8dp corners, hairline borders, Barlow Condensed upper-case
 * labels and numbers, Barlow body text.
 * Kept from the original kit: contrast-checked colours, 48dp touch targets, labels for screen
 * readers, RTL-aware back button and decorations.
 */
import React, { useState } from "react";
import {
  ActivityIndicator,
  Image,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
  type ImageSourcePropType,
  type TextInputProps,
  type PressableStateCallbackType,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { AQA_STROKE_BARS, getBadgeImageSource, getBadgeTint, getStrokeBarLabel } from "../assets/badges";
import type { SupportedLocale } from "../i18n/translations";
import { useMemberStore } from "../state/MemberStore";
import { AqaTokens, aqaColors, aqaFonts } from "../theme/tokens";

export type AqaIconName = React.ComponentProps<typeof Ionicons>["name"];

const T = AqaTokens;

const LOGO_MARK: ImageSourcePropType = require("../../assets/images/aqa-members-mark.png");
// Width / height of assets/images/aqa-members-mark.png (512 x 422).
const LOGO_MARK_RATIO = 512 / 422;

/** Pressed feedback that never changes layout bounds: opacity only, plus ripple on Android. */
const pressedOpacity = ({ pressed }: PressableStateCallbackType) =>
  pressed ? { opacity: 0.82 } : null;

/** Expands a small visual control to the 48dp minimum without changing its look. */
function hitSlopFor(visualHeight: number) {
  const pad = Math.max(0, Math.ceil((T.touch.min - visualHeight) / 2));
  return { top: pad, bottom: pad, left: 4, right: 4 };
}

/** The AQA Members logo (cyan "members" chevron A). Decorative unless a label is given. */
export function AqaLogoMark({
  height = 32,
  style,
  accessibilityLabel,
}: {
  height?: number;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}) {
  return (
    <View
      style={style}
      accessible={Boolean(accessibilityLabel)}
      accessibilityRole={accessibilityLabel ? "image" : undefined}
      accessibilityLabel={accessibilityLabel}
      importantForAccessibility={accessibilityLabel ? "yes" : "no-hide-descendants"}
    >
      <Image source={LOGO_MARK} style={{ height, width: height * LOGO_MARK_RATIO }} resizeMode="contain" />
    </View>
  );
}

/**
 * Diagonal cyan bar echoing the logo's chevron. Purely decorative: place it inside a parent with
 * `overflow: "hidden"`. It sits on the end side and leans the other way in Arabic.
 */
export function AqaChevronStripe({
  width = 28,
  offset = 36,
  color = aqaColors.accent,
  opacity = 1,
}: {
  width?: number;
  offset?: number;
  color?: string;
  opacity?: number;
}) {
  const { isRtl } = useMemberStore();
  return (
    <View
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={[
        styles.chevronStripe,
        {
          width,
          end: offset,
          backgroundColor: color,
          opacity,
          transform: [{ rotate: isRtl ? "-24deg" : "24deg" }],
        },
      ]}
    />
  );
}

/**
 * Big upper-case screen title for the tab screens, with a short cyan bar under it.
 */
export function AqaScreenTitle({ title, rightSlot }: { title: string; rightSlot?: React.ReactNode }) {
  return (
    <View style={styles.screenTitleRow}>
      <View style={{ flex: 1 }}>
        <Text accessibilityRole="header" style={styles.screenTitle} numberOfLines={1}>
          {title}
        </Text>
        <View style={styles.screenTitleBar} />
      </View>
      {rightSlot ? <View style={{ marginStart: 10 }}>{rightSlot}</View> : null}
    </View>
  );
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

/**
 * Screen background: true black. `showOceanImage` is kept so existing screens compile; the
 * Scoreboard look no longer draws the ocean photo or glows.
 */
export function AqaAmbientBackground({
  children,
}: {
  children: React.ReactNode;
  showOceanImage?: boolean;
}) {
  return <View style={styles.ambientRoot}>{children}</View>;
}

/**
 * Flat card with a hairline border. `glowEffect` marks the featured card with a cyan top bar;
 * `accentColor` tints the border and the top bar instead.
 */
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
  const borderColor = accentColor ? `${accentColor}55` : aqaColors.borderSubtle;
  const barColor = accentColor ?? (glowEffect ? aqaColors.accent : null);

  const content = (
    <View style={[styles.card, { borderColor, padding }, style]}>
      {barColor ? (
        <View style={[styles.cardTopBar, { backgroundColor: barColor }]} pointerEvents="none" />
      ) : null}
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
  // Filled: primary (cyan) and success (green), black text. Outline: secondary (white) and danger (red).
  const filled = !secondary && !danger;
  const bg = !filled ? "transparent" : success ? aqaColors.success : aqaColors.primary;
  const border = danger
    ? "rgba(248, 113, 113, 0.7)"
    : secondary
    ? aqaColors.borderStrong
    : success
    ? aqaColors.success
    : aqaColors.primary;
  const textCol = danger ? aqaColors.dangerText : secondary ? aqaColors.textPrimary : aqaColors.onPrimary;
  const iconCol = secondary ? aqaColors.accent : textCol;
  const isDisabled = disabled || loading || !onPress;
  const height = compact ? T.touch.compact : T.touch.button;

  return (
    <Pressable
      disabled={isDisabled}
      onPress={onPress}
      hitSlop={compact ? hitSlopFor(height) : undefined}
      android_ripple={{ color: filled ? aqaColors.rippleDark : aqaColors.rippleLight }}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      style={(state) => [
        styles.button,
        {
          backgroundColor: bg,
          borderColor: border,
          minHeight: height,
          paddingHorizontal: compact ? 14 : 20,
          opacity: disabled ? 0.4 : 1,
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
              color={iconCol}
              accessible={false}
              importantForAccessibility="no"
            />
          ) : null}
          <Text
            numberOfLines={1}
            style={[
              styles.buttonText,
              { color: textCol, fontSize: compact ? T.fontSize.label + 1 : T.fontSize.bodyLarge + 1 },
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
              compact && { paddingHorizontal: 9 },
              active && styles.langPillItemActive,
              pressedOpacity(state),
            ]}
          >
            <Text style={[styles.langPillText, active && styles.langPillTextActive]}>{item.label}</Text>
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
            style={(state) => [styles.segmentedItem, active && styles.segmentedItemActive, pressedOpacity(state)]}
          >
            <Text numberOfLines={1} style={[styles.segmentedText, active && styles.segmentedTextActive]}>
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
      <View style={styles.emptyIconBox} importantForAccessibility="no-hide-descendants">
        <Ionicons name={icon} size={T.icon.lg + 6} color={accentColor} />
      </View>
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptyBody}>{body}</Text>
    </View>
  );
}

/**
 * Labelled text input. The visible label is tied to the input for screen readers, text alignment
 * follows the app direction, and the border turns cyan while the field has focus.
 */
export function AqaTextField({
  label,
  nativeID,
  invalid = false,
  style,
  ref,
  onFocus,
  onBlur,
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
  const [focused, setFocused] = useState(false);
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
        selectionColor={aqaColors.accent}
        cursorColor={aqaColors.accent}
        onFocus={(e) => {
          setFocused(true);
          onFocus?.(e);
        }}
        onBlur={(e) => {
          setFocused(false);
          onBlur?.(e);
        }}
        {...inputProps}
        style={[
          styles.input,
          inputProps.multiline && styles.inputMultiline,
          focused && styles.inputFocused,
          invalid && styles.inputInvalid,
          isRtl && { textAlign: "right" },
        ]}
      />
    </View>
  );
}

const STROKE_SEGMENTS = 10;

/**
 * One stroke bar on the AQA 0-200 % scale, read-only, drawn as 10 scoreboard segments of 20 %:
 * the first 5 are the technique zone (cyan), the last 5 the elite zone (amber).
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
  const zoneText = isElite ? t("progress.zone_elite") : t("progress.zone_tech");

  return (
    <View style={[styles.strokeRow, isLastTouched && styles.strokeRowRecent]}>
      <View style={styles.strokeHeader}>
        <Image
          source={getBadgeImageSource(def.asset)}
          style={[styles.strokeMascotImg, getBadgeTint(def.asset)]}
          resizeMode="contain"
          accessible={false}
        />
        <View style={{ flex: 1 }}>
          <View style={styles.strokeTitleLine}>
            <Text numberOfLines={2} style={styles.strokeTitle}>
              {label}
            </Text>
            {isLastTouched ? (
              <View style={styles.recentChip}>
                <Text style={styles.recentChipText}>{t("progress.bar_recent")}</Text>
              </View>
            ) : null}
          </View>
          <Text style={[styles.strokeZone, { color: activeColor }]}>{zoneText}</Text>
        </View>
        <Text style={[styles.strokeValue, { color: activeColor }]}>
          {clamped}
          <Text style={styles.strokeValueUnit}>%</Text>
        </Text>
      </View>

      <View
        style={styles.segmentTrack}
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel={`${label}, ${zoneText}`}
        accessibilityValue={{ min: 0, max: 200, now: clamped, text: `${clamped}%` }}
      >
        {Array.from({ length: STROKE_SEGMENTS }, (_, i) => {
          const fill = Math.max(0, Math.min(1, (clamped - i * 20) / 20));
          const segColor = i < STROKE_SEGMENTS / 2 ? aqaColors.accent : aqaColors.warning;
          return (
            <View key={i} style={[styles.segment, i === STROKE_SEGMENTS / 2 && styles.segmentZoneStart]}>
              {fill > 0 ? (
                <View style={{ width: `${fill * 100}%`, height: "100%", backgroundColor: segColor }} />
              ) : null}
            </View>
          );
        })}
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
      <View style={styles.statTileTop}>
        <Text style={styles.statLabel} numberOfLines={2}>
          {label}
        </Text>
        {icon ? <Ionicons name={icon} size={T.icon.sm} color={accentColor} accessible={false} /> : null}
      </View>
      <Text style={[styles.statValue, { color: accentColor }]} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
    </View>
  );
}

/**
 * Row of 2-4 key numbers split by hairlines, like a scoreboard. Each cell is read as
 * "label: value" by screen readers.
 */
export function AqaStatStrip({
  items,
  style,
}: {
  items: Array<{ key: string; label: string; value: string; suffix?: string; color?: string }>;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.statStrip, style]}>
      {items.map((item, idx) => (
        <View
          key={item.key}
          style={[styles.statStripCell, idx > 0 && styles.statStripDivider]}
          accessible
          accessibilityLabel={`${item.label}: ${item.value}${item.suffix ?? ""}`}
        >
          <Text style={styles.statStripLabel} numberOfLines={1}>
            {item.label}
          </Text>
          <Text style={[styles.statStripValue, item.color ? { color: item.color } : null]} numberOfLines={1}>
            {item.value}
            {item.suffix ? <Text style={styles.statStripSuffix}>{item.suffix}</Text> : null}
          </Text>
        </View>
      ))}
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

const F = aqaFonts;

const styles = StyleSheet.create({
  chevronStripe: {
    position: "absolute",
    top: -60,
    bottom: -60,
  },
  screenTitleRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    marginBottom: T.spacing.xs,
  },
  screenTitle: {
    color: aqaColors.textPrimary,
    fontFamily: F.displayHeavy,
    fontSize: T.fontSize.display + 4,
    letterSpacing: T.letterSpacing.title,
    textTransform: "uppercase",
  },
  screenTitleBar: {
    width: 28,
    height: 3,
    backgroundColor: aqaColors.accent,
    marginTop: 2,
  },
  strokeRow: {
    paddingVertical: T.spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: aqaColors.borderSubtle,
  },
  strokeRowRecent: {
    borderBottomColor: aqaColors.borderAccent,
  },
  strokeHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  strokeMascotImg: {
    width: 28,
    height: 28,
  },
  strokeTitleLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    flexWrap: "wrap",
  },
  strokeTitle: {
    color: aqaColors.textPrimary,
    fontFamily: F.display,
    fontSize: T.fontSize.title,
    letterSpacing: T.letterSpacing.title,
    textTransform: "uppercase",
    flexShrink: 1,
  },
  strokeZone: {
    fontFamily: F.display,
    fontSize: T.fontSize.caption,
    letterSpacing: T.letterSpacing.label,
    textTransform: "uppercase",
    marginTop: 1,
  },
  recentChip: {
    borderRadius: T.radii.xs,
    borderWidth: 1,
    borderColor: aqaColors.accent,
    backgroundColor: aqaColors.accentTint,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  recentChipText: {
    color: aqaColors.accent,
    fontFamily: F.display,
    fontSize: T.fontSize.caption,
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
  strokeValue: {
    fontFamily: F.displayHeavy,
    fontSize: T.fontSize.stat,
    fontVariant: ["tabular-nums"],
    lineHeight: T.fontSize.stat + 2,
  },
  strokeValueUnit: {
    fontFamily: F.displaySemi,
    fontSize: T.fontSize.body,
    color: aqaColors.textMuted,
  },
  segmentTrack: {
    flexDirection: "row",
    gap: 3,
    marginTop: T.spacing.xs,
  },
  segment: {
    flex: 1,
    height: 10,
    backgroundColor: aqaColors.surfaceControl,
    overflow: "hidden",
  },
  segmentZoneStart: {
    // A slightly wider gap marks the 100 % line between technique and elite.
    marginStart: 3,
  },
  trackLegendRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 6,
    gap: 6,
  },
  trackLegendMuted: {
    color: aqaColors.textLight,
    fontFamily: F.displaySemi,
    fontSize: T.fontSize.caption,
    letterSpacing: 0.4,
  },
  trackLegendTeal: {
    color: aqaColors.accent,
    fontFamily: F.displaySemi,
    fontSize: T.fontSize.caption,
    letterSpacing: 0.4,
    flexShrink: 1,
    textAlign: "center",
  },
  trackLegendElite: {
    color: aqaColors.warning,
    fontFamily: F.displaySemi,
    fontSize: T.fontSize.caption,
    letterSpacing: 0.4,
  },
  statTile: {
    flex: 1,
    minWidth: 100,
    backgroundColor: aqaColors.surface,
    borderRadius: T.radii.md,
    borderWidth: 1,
    borderColor: aqaColors.borderSubtle,
    padding: 12,
    gap: 6,
  },
  statTileTop: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 6,
  },
  statValue: {
    fontFamily: F.displayHeavy,
    fontSize: T.fontSize.display + 2,
    fontVariant: ["tabular-nums"],
  },
  statLabel: {
    flex: 1,
    color: aqaColors.textMuted,
    fontFamily: F.display,
    fontSize: T.fontSize.caption,
    letterSpacing: T.letterSpacing.label,
    textTransform: "uppercase",
  },
  statStrip: {
    flexDirection: "row",
    backgroundColor: aqaColors.surface,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: aqaColors.borderSubtle,
  },
  statStripCell: {
    flex: 1,
    alignItems: "center",
    paddingVertical: T.spacing.sm,
    paddingHorizontal: 6,
  },
  statStripDivider: {
    borderStartWidth: 1,
    borderStartColor: aqaColors.borderSubtle,
  },
  statStripLabel: {
    color: aqaColors.textMuted,
    fontFamily: F.display,
    fontSize: T.fontSize.caption,
    letterSpacing: T.letterSpacing.label,
    textTransform: "uppercase",
  },
  statStripValue: {
    color: aqaColors.textPrimary,
    fontFamily: F.displayHeavy,
    fontSize: T.fontSize.stat,
    fontVariant: ["tabular-nums"],
    marginTop: 2,
  },
  statStripSuffix: {
    color: aqaColors.textMuted,
    fontFamily: F.displaySemi,
    fontSize: T.fontSize.bodyLarge,
  },
  fieldLabel: {
    color: aqaColors.textMuted,
    fontFamily: F.display,
    fontSize: T.fontSize.caption,
    letterSpacing: T.letterSpacing.label,
    textTransform: "uppercase",
    marginBottom: 8,
  },
  input: {
    backgroundColor: aqaColors.surfaceControl,
    borderRadius: T.radii.sm,
    borderWidth: 1,
    borderColor: aqaColors.borderSubtle,
    color: aqaColors.textPrimary,
    fontFamily: F.bodyMedium,
    paddingHorizontal: 14,
    minHeight: T.touch.button,
    fontSize: T.fontSize.bodyLarge,
  },
  inputMultiline: {
    minHeight: 96,
    paddingVertical: 12,
    textAlignVertical: "top",
  },
  inputFocused: {
    borderColor: aqaColors.accent,
  },
  inputInvalid: {
    borderColor: "rgba(248, 113, 113, 0.8)",
  },
  errorBanner: {
    marginTop: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: aqaColors.statusDangerSoft,
    borderRadius: T.radii.sm,
    borderWidth: 1,
    borderStartWidth: 3,
    borderColor: "rgba(248, 113, 113, 0.55)",
    padding: 12,
  },
  errorBannerText: {
    flex: 1,
    color: aqaColors.dangerText,
    fontFamily: F.bodySemi,
    fontSize: T.fontSize.body,
    lineHeight: 20,
  },
  ambientRoot: {
    flex: 1,
    backgroundColor: aqaColors.background,
  },
  card: {
    backgroundColor: aqaColors.surface,
    borderRadius: T.radii.md,
    borderWidth: 1,
    overflow: "hidden",
    position: "relative",
  },
  cardTopBar: {
    position: "absolute",
    top: 0,
    start: 0,
    end: 0,
    height: 2,
  },
  button: {
    borderRadius: T.radii.sm,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
    flexDirection: "row",
    gap: 8,
  },
  buttonText: {
    fontFamily: F.display,
    letterSpacing: T.letterSpacing.label,
    textTransform: "uppercase",
  },
  sectionHeaderRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    paddingBottom: T.spacing.xs,
    borderBottomWidth: 1,
    borderBottomColor: aqaColors.borderSubtle,
  },
  sectionEyebrow: {
    color: aqaColors.accent,
    fontFamily: F.display,
    fontSize: T.fontSize.caption,
    letterSpacing: T.letterSpacing.label,
    textTransform: "uppercase",
    marginBottom: 2,
  },
  sectionTitle: {
    color: aqaColors.textPrimary,
    fontFamily: F.displayHeavy,
    fontSize: T.fontSize.headline,
    letterSpacing: T.letterSpacing.title,
    textTransform: "uppercase",
  },
  sectionSubtitle: {
    color: aqaColors.textMuted,
    fontFamily: F.body,
    fontSize: T.fontSize.label,
    marginTop: 2,
  },
  langPillWrap: {
    flexDirection: "row",
    backgroundColor: aqaColors.surfaceSunken,
    borderRadius: T.radii.sm,
    padding: 2,
    borderWidth: 1,
    borderColor: aqaColors.borderSubtle,
  },
  langPillItem: {
    paddingHorizontal: 10,
    paddingVertical: 0,
    borderRadius: T.radii.xs,
    justifyContent: "center",
  },
  langPillItemActive: {
    backgroundColor: aqaColors.surfaceSelected,
  },
  langPillText: {
    color: aqaColors.textMuted,
    fontFamily: F.display,
    fontSize: T.fontSize.label,
    letterSpacing: 0.8,
  },
  langPillTextActive: {
    color: aqaColors.accent,
  },
  segmentedWrap: {
    flexDirection: "row",
    backgroundColor: aqaColors.surfaceSunken,
    borderRadius: T.radii.sm,
    padding: 3,
    borderWidth: 1,
    borderColor: aqaColors.borderSubtle,
    gap: 3,
  },
  segmentedItem: {
    flex: 1,
    paddingVertical: 9,
    paddingHorizontal: 8,
    borderRadius: T.radii.xs,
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
    fontFamily: F.display,
    fontSize: T.fontSize.body,
    letterSpacing: 0.8,
    textTransform: "uppercase",
  },
  segmentedTextActive: {
    color: aqaColors.accent,
  },
  emptyWrap: {
    alignItems: "center",
    paddingVertical: T.spacing.lg,
    paddingHorizontal: T.spacing.md,
    gap: T.spacing.xs,
  },
  emptyIconBox: {
    width: 64,
    height: 64,
    borderRadius: T.radii.md,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: aqaColors.accentTint,
    borderWidth: 1,
    borderColor: aqaColors.borderAccent,
    marginBottom: T.spacing.xs,
  },
  emptyTitle: {
    color: aqaColors.textPrimary,
    fontFamily: F.displayHeavy,
    fontSize: T.fontSize.title + 2,
    letterSpacing: T.letterSpacing.title,
    textTransform: "uppercase",
    textAlign: "center",
  },
  emptyBody: {
    color: aqaColors.textMuted,
    fontFamily: F.body,
    fontSize: T.fontSize.body,
    lineHeight: 22,
    textAlign: "center",
    maxWidth: 340,
  },
  screenHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: aqaColors.shell,
    borderBottomWidth: 1,
    borderBottomColor: aqaColors.borderSubtle,
    paddingHorizontal: 12,
    paddingBottom: 10,
  },
  screenHeaderBack: {
    width: T.touch.min,
    height: T.touch.min,
    borderRadius: T.radii.sm,
    borderWidth: 1,
    borderColor: aqaColors.borderStrong,
    backgroundColor: aqaColors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  screenHeaderTitle: {
    color: aqaColors.textPrimary,
    fontFamily: F.displayHeavy,
    fontSize: T.fontSize.headline,
    letterSpacing: T.letterSpacing.title,
    textTransform: "uppercase",
  },
  screenHeaderSubtitle: {
    color: aqaColors.textMuted,
    fontFamily: F.body,
    fontSize: T.fontSize.label,
    marginTop: 1,
  },
});
