/**
 * Shared AQA kit for the members app, same look as the coach app (see src/theme/tokens.ts):
 * AQA cyan on true black, sharp 4-8dp corners, hairline borders, Barlow in Latin, Cairo in Arabic.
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
  type TextProps,
  type TextStyle,
  type PressableStateCallbackType,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import type { SupportedLocale } from "../i18n/translations";
import { useMemberStore } from "../state/MemberStore";
import { AqaTokens, aqaColors, aqaFonts, aqaType, type AqaTextRole } from "../theme/tokens";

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

/** Text by role: the role picks the family, so Arabic gets Cairo and never Barlow. */
export function Txt({
  v = "body",
  color = aqaColors.text,
  style,
  ...rest
}: TextProps & { v?: AqaTextRole; color?: string; style?: StyleProp<TextStyle> }) {
  const { isRtl } = useMemberStore();
  return <Text {...rest} style={[aqaType(v, isRtl), { color }, style]} />;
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
        <Txt v="heading" numberOfLines={1} accessibilityRole="header">
          {title}
        </Txt>
        {subtitle ? (
          <Txt v="meta" color={aqaColors.textMuted} numberOfLines={1}>
            {subtitle}
          </Txt>
        ) : null}
      </View>
      {rightSlot}
    </View>
  );
}

/** Screen background: true black. */
export function AqaAmbientBackground({ children }: { children: React.ReactNode }) {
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
          <Txt v={compact ? "label" : "button"} color={textCol} numberOfLines={2} style={{ flexShrink: 1, textAlign: "center" }}>
            {label}
          </Txt>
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
        <Txt v="heading" accessibilityRole="header">
          {title}
        </Txt>
        {subtitle ? (
          <Txt v="meta" color={aqaColors.textMuted}>
            {subtitle}
          </Txt>
        ) : null}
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
            <Txt v="button" color={active ? aqaColors.accent : aqaColors.textMuted} numberOfLines={1}>
              {labels[idx] ?? String(val)}
            </Txt>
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
      <Txt v="heading" style={{ textAlign: "center" }}>
        {title}
      </Txt>
      <Txt color={aqaColors.textMuted} style={{ textAlign: "center", maxWidth: 340 }}>
        {body}
      </Txt>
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
      <Txt v="label" color={aqaColors.textMuted} nativeID={`${nativeID}-label`} style={{ marginBottom: 8 }}>
        {label}
      </Txt>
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
          isRtl && { textAlign: "right", fontFamily: aqaType("body", true).fontFamily },
        ]}
      />
    </View>
  );
}

/** Error message announced as soon as it appears. */
export function AqaErrorBanner({ message }: { message: string }) {
  return (
    <View style={styles.errorBanner} accessibilityRole="alert" accessibilityLiveRegion="assertive">
      <Ionicons name="alert-circle" size={T.icon.md} color={aqaColors.dangerText} accessible={false} />
      <Txt v="strong" color={aqaColors.dangerText} style={{ flex: 1 }}>
        {message}
      </Txt>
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
});
