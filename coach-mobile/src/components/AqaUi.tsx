import React, { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextProps,
  type TextStyle,
  type ViewStyle,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import {
  AQA_OFFICIAL_BADGES,
  AQA_STROKE_BARS,
  getBadgeImageSource,
  getBadgeLabel,
  getStrokeBarLabel,
  getStrokeBarShortLabel,
} from "../assets/badges";
import { coachApiClient } from "../api/client";
import type { HonorBadgeType, StrokeBarKey, StrokeBars } from "../contract";
import { formatDay, formatTimeRange } from "../i18n/format";
import type { SupportedLocale } from "../i18n/translations";
import { useCoachStore } from "../state/CoachStore";
import { AqaTokens, aqaColors as C, aqaType, type AqaTextRole } from "../theme/tokens";

export type AqaIconName = React.ComponentProps<typeof Ionicons>["name"];

const T = AqaTokens;
const GUTTER = T.spacing.md;

/** Expands a small visual control to the 48dp minimum without changing its look. */
function hitSlopFor(visualHeight: number) {
  const pad = Math.max(0, Math.ceil((T.touch.min - visualHeight) / 2));
  return { top: pad, bottom: pad, left: 4, right: 4 };
}

const pressedStyle = (pressed: boolean): ViewStyle | null => (pressed ? { opacity: 0.7 } : null);

// Text and icons ----------------------------------------------------------------------------------

/** All text goes through here: the role picks the family, so Arabic gets Cairo and never Barlow. */
export function Txt({
  v = "body",
  color = C.text,
  style,
  ...rest
}: TextProps & { v?: AqaTextRole; color?: string; style?: StyleProp<TextStyle> }) {
  const { isRtl } = useCoachStore();
  return <Text {...rest} style={[aqaType(v, isRtl), { color }, style]} />;
}

/** Decorative icon: the text beside it says the same thing. */
export function Icon({ name, size = T.icon.md, color = C.textMuted }: { name: AqaIconName; size?: number; color?: string }) {
  return <Ionicons name={name} size={size} color={color} accessible={false} importantForAccessibility="no" />;
}

/** Points the way the reading goes: right in French and English, left in Arabic. */
export function ForwardIcon({ size = T.icon.md, color = C.textMuted }: { size?: number; color?: string }) {
  const { isRtl } = useCoachStore();
  return <Icon name={isRtl ? "chevron-back" : "chevron-forward"} size={size} color={color} />;
}

export function AqaBadgeImage({ asset, size, dim = false }: { asset?: string | null; size: number; dim?: boolean }) {
  // The elephant mascot is a plain black silhouette.
  const dark = (asset ?? "").includes("elephant");
  return (
    <View
      importantForAccessibility="no-hide-descendants"
      style={[
        { width: size, height: size, alignItems: "center", justifyContent: "center", opacity: dim ? 0.3 : 1 },
        dark && { borderRadius: size / 2, backgroundColor: C.mascotDisc },
      ]}
    >
      <Image
        source={getBadgeImageSource(asset)}
        style={{ width: dark ? size * 0.66 : size, height: dark ? size * 0.66 : size }}
        resizeMode="contain"
      />
    </View>
  );
}

// Screen frame ------------------------------------------------------------------------------------

/** Full-height screen that keeps the focused field above the keyboard. */
export function AqaScreen({ children }: { children: React.ReactNode }) {
  return (
    <KeyboardAvoidingView behavior="padding" style={styles.screen}>
      {children}
    </KeyboardAvoidingView>
  );
}

export function AqaIconButton({
  icon,
  label,
  onPress,
  color = C.text,
  busy = false,
  children,
}: {
  icon: AqaIconName;
  label: string;
  onPress: () => void;
  color?: string;
  busy?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={busy}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy, disabled: busy }}
      android_ripple={{ color: C.rippleLight, borderless: true, radius: 24 }}
      style={({ pressed }) => [styles.iconButton, pressedStyle(pressed)]}
    >
      {busy ? <ActivityIndicator size="small" color={C.primary} /> : <Icon name={icon} size={T.icon.lg} color={color} />}
      {children}
    </Pressable>
  );
}

/** Header of the screens opened on top of the tabs. */
export function AqaScreenHeader({
  title,
  subtitle,
  rightSlot,
}: {
  title: string;
  subtitle?: string;
  rightSlot?: React.ReactNode;
}) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { t, isRtl } = useCoachStore();
  return (
    <View style={[styles.header, { paddingTop: insets.top + 4 }]}>
      <AqaIconButton
        icon={isRtl ? "arrow-forward" : "arrow-back"}
        label={t("common.back")}
        onPress={() => router.back()}
      />
      <View style={styles.flex}>
        <Txt v="heading" numberOfLines={1} accessibilityRole="header">
          {title}
        </Txt>
        {subtitle ? (
          <Txt v="meta" color={C.textMuted} numberOfLines={1}>
            {subtitle}
          </Txt>
        ) : null}
      </View>
      {rightSlot}
    </View>
  );
}

/** Header of the five tabs: the screen's name, refresh, messages and notifications. */
export function AqaTabHeader({ title, subtitle }: { title: string; subtitle?: string }) {
  const { bootstrap, notifySettings, outboxItems, rejectedItems, isRefreshing, t, refreshWorkspace, hasUnreadChat } =
    useCoachStore();
  const [notifOpen, setNotifOpen] = useState(false);
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const alertCount =
    (bootstrap?.coachNotifications ?? []).filter((n) => !notifySettings.dismissedIds.includes(n.id)).length +
    (bootstrap?.pendingRequests ?? []).filter((r) => r.isIncomingRequest).length;
  const syncNotes = [
    rejectedItems.length > 0 ? t("common.rejected_sync", { count: rejectedItems.length }) : null,
    outboxItems.length > 0 ? t("common.pending_sync", { count: outboxItems.length }) : null,
  ].filter(Boolean);

  return (
    <View style={{ paddingTop: insets.top }}>
      <View style={styles.tabHeader}>
        <View style={styles.flex}>
          <Txt v="screen" numberOfLines={1} adjustsFontSizeToFit accessibilityRole="header">
            {title}
          </Txt>
          {subtitle ? (
            <Txt v="meta" color={C.textMuted} numberOfLines={1}>
              {subtitle}
            </Txt>
          ) : null}
        </View>
        <AqaIconButton icon="refresh" label={t("common.refresh")} busy={isRefreshing} onPress={() => void refreshWorkspace()} />
        <AqaIconButton
          icon={hasUnreadChat ? "chatbubbles" : "chatbubbles-outline"}
          label={hasUnreadChat ? `${t("messages.title")}, ${t("messages.unread")}` : t("messages.title")}
          onPress={() => router.push("/messages")}
        >
          {hasUnreadChat ? <View style={styles.dot} /> : null}
        </AqaIconButton>
        <AqaIconButton
          icon={alertCount > 0 ? "notifications" : "notifications-outline"}
          label={
            alertCount > 0
              ? `${t("header.notifications")}, ${t("header.notifications_count", { count: alertCount })}`
              : t("header.notifications")
          }
          onPress={() => setNotifOpen(true)}
        >
          {alertCount > 0 ? (
            <View style={styles.count}>
              <Txt v="tiny" color={C.onPrimary}>
                {alertCount > 99 ? "99+" : alertCount}
              </Txt>
            </View>
          ) : null}
        </AqaIconButton>
      </View>

      {/* Work saved on the phone but not on the server is worth a line on every tab. */}
      {syncNotes.length > 0 ? (
        <Pressable
          onPress={() => router.navigate("/profile")}
          accessibilityRole="button"
          accessibilityLabel={syncNotes.join(", ")}
          style={({ pressed }) => [
            styles.notice,
            { backgroundColor: rejectedItems.length > 0 ? C.dangerSoft : C.warningSoft },
            pressedStyle(pressed),
          ]}
        >
          <Icon name="cloud-offline-outline" color={rejectedItems.length > 0 ? C.danger : C.warning} />
          <Txt v="strong" color={rejectedItems.length > 0 ? C.danger : C.warning} style={styles.flex}>
            {syncNotes.join(" · ")}
          </Txt>
          <ForwardIcon color={rejectedItems.length > 0 ? C.danger : C.warning} />
        </Pressable>
      ) : null}

      <NotificationSheet visible={notifOpen} onClose={() => setNotifOpen(false)} />
    </View>
  );
}

/** Reminds the head coach that only some groups are listed, and leads to the choice. */
export function AqaScopeLine() {
  const { groupScope, bootstrap, user, t } = useCoachStore();
  const router = useRouter();
  if (!groupScope) return null;
  const names = [
    ...(user && groupScope.includes(user.coachId) ? [t("scope.mine")] : []),
    ...(bootstrap?.allCoaches ?? []).filter((c) => c.id !== user?.coachId && groupScope.includes(c.id)).map((c) => c.name),
  ].join(", ");
  return (
    <Pressable
      onPress={() => router.navigate("/profile")}
      accessibilityRole="button"
      accessibilityLabel={`${t("scope.title")}: ${names}`}
      style={({ pressed }) => [styles.scope, pressedStyle(pressed)]}
    >
      <Icon name="filter" size={T.icon.sm} color={C.primary} />
      <Txt v="label" color={C.primary} numberOfLines={1} style={styles.flex}>
        {names}
      </Txt>
      <ForwardIcon size={T.icon.sm} color={C.primary} />
    </Pressable>
  );
}

function NotificationSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const {
    bootstrap,
    notifySettings,
    locale,
    t,
    refreshWorkspace,
    dismissNotification,
    dismissAllNotifications,
    sendTestLocalNotification,
  } = useCoachStore();

  const notifs = (bootstrap?.coachNotifications ?? []).filter((n) => !notifySettings.dismissedIds.includes(n.id));
  const requests = (bootstrap?.pendingRequests ?? []).filter((r) => r.isIncomingRequest);
  const announcement =
    typeof bootstrap?.appConfig?.announcement === "string" ? bootstrap.appConfig.announcement.trim() : "";

  const respond = async (id: string, accept: boolean) => {
    try {
      await coachApiClient.respondReplacement(id, accept);
      await refreshWorkspace();
    } catch (err) {
      Alert.alert(t("common.error"), err instanceof Error ? err.message : t("common.error"));
    }
  };

  return (
    <AqaSheet visible={visible} onClose={onClose} title={t("header.notifications")}>
      <ScrollView style={{ flexGrow: 0 }}>
        {announcement ? (
          <View style={styles.sheetItem}>
            <Txt v="label" color={C.primary}>
              {t("notif.official_announcement")}
            </Txt>
            <Txt>{announcement}</Txt>
          </View>
        ) : null}

        {requests.map((rep) => (
          <View key={rep.id} style={styles.sheetItem}>
            <Txt v="strong">{t("notif.replacement_request", { name: rep.originalCoachName })}</Txt>
            <Txt v="meta" color={C.textMuted}>
              {rep.groupName} · {formatDay(rep.sessionDate, locale)} · {formatTimeRange(rep.startTime, rep.endTime)}
            </Txt>
            <View style={styles.pair}>
              <AqaButton kind="secondary" label={t("replacements.decline")} onPress={() => void respond(rep.id, false)} style={styles.flex} />
              <AqaButton label={t("replacements.accept")} onPress={() => void respond(rep.id, true)} style={styles.flex} />
            </View>
          </View>
        ))}

        {notifs.map((n) => (
          <View key={n.id} style={[styles.sheetItem, styles.row]}>
            <View style={styles.flex}>
              {n.isNewClient ? <AqaTag label={t("common.new")} tone="primary" /> : null}
              <Txt v="strong">{n.title}</Txt>
              {n.event || n.message ? (
                <Txt v="meta" color={C.textMuted}>
                  {n.event
                    ? t(n.event === "transfer" && !n.fromGroupName ? "notif.joined" : `notif.${n.event}`, { group: n.groupName, from: n.fromGroupName })
                    : n.message}
                </Txt>
              ) : null}
              {n.createdAt ? (
                <Txt v="meta" color={C.textMuted}>
                  {formatDay(n.createdAt, locale)}
                </Txt>
              ) : null}
            </View>
            <AqaIconButton icon="close" color={C.textMuted} label={`${t("notif.dismiss")}: ${n.title}`} onPress={() => void dismissNotification(n.id)} />
          </View>
        ))}

        {!announcement && requests.length === 0 && notifs.length === 0 ? (
          <AqaEmpty icon="notifications-off-outline" text={t("notif.empty")} />
        ) : null}
      </ScrollView>
      <View style={styles.pair}>
        <AqaButton kind="secondary" label={t("notif.test_short")} onPress={() => void sendTestLocalNotification()} style={styles.flex} />
        {notifs.length > 0 ? (
          <AqaButton
            kind="secondary"
            label={t("notif.clear_all")}
            onPress={() => void dismissAllNotifications(notifs.map((n) => n.id))}
            style={styles.flex}
          />
        ) : null}
      </View>
    </AqaSheet>
  );
}

/** Bottom sheet. Modals sit outside the app's root view, so the reading direction is set again here. */
export function AqaSheet({
  visible,
  onClose,
  title,
  children,
}: {
  visible: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const { t, isRtl } = useCoachStore();
  return (
    <Modal visible={visible} transparent animationType="slide" statusBarTranslucent onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={[styles.sheetBackdrop, { direction: isRtl ? "rtl" : "ltr" }]}>
        {/* Tapping the dimmed area closes the sheet; the close button is the labelled path. */}
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessible={false} importantForAccessibility="no" />
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) }]} accessibilityViewIsModal>
          <View style={styles.row}>
            <Txt v="heading" accessibilityRole="header" style={styles.flex}>
              {title}
            </Txt>
            <AqaIconButton icon="close" label={t("common.close")} onPress={onClose} />
          </View>
          {children}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** Actions fixed under the content, above the gesture bar. */
export function AqaBottomBar({ children }: { children: React.ReactNode }) {
  const insets = useSafeAreaInsets();
  return <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, 12) }]}>{children}</View>;
}

// Controls ----------------------------------------------------------------------------------------

export function AqaButton({
  label,
  onPress,
  kind = "primary",
  compact = false,
  loading = false,
  disabled = false,
  style,
  icon,
  accessibilityLabel,
}: {
  label: string;
  onPress: () => void;
  kind?: "primary" | "secondary" | "danger";
  compact?: boolean;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  icon?: AqaIconName;
  accessibilityLabel?: string;
}) {
  const color = disabled ? C.textMuted : kind === "primary" ? C.onPrimary : kind === "danger" ? C.danger : C.text;
  const height = compact ? 40 : T.touch.button;
  const off = disabled || loading;
  return (
    <Pressable
      disabled={off}
      onPress={onPress}
      hitSlop={compact ? hitSlopFor(height) : undefined}
      android_ripple={{ color: kind === "primary" ? C.rippleDark : C.rippleLight }}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: off, busy: loading }}
      style={({ pressed }) => [
        styles.button,
        { minHeight: height, paddingHorizontal: compact ? 12 : 16 },
        kind === "primary"
          ? { backgroundColor: disabled ? C.surfaceSelected : C.primary }
          : { borderWidth: 1, borderColor: C.borderStrong },
        pressedStyle(pressed),
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={color} />
      ) : (
        <>
          {icon ? <Icon name={icon} color={color} /> : null}
          <Txt v={compact ? "label" : "button"} color={color} numberOfLines={2} style={styles.buttonText}>
            {label}
          </Txt>
        </>
      )}
    </Pressable>
  );
}

/** Tabs inside a screen. */
export function AqaSegmented({
  labels,
  value,
  onChange,
}: {
  labels: string[];
  value: number;
  onChange: (index: number) => void;
}) {
  return (
    <View style={styles.segmented} accessibilityRole="tablist">
      {labels.map((label, index) => {
        const active = index === value;
        return (
          <Pressable
            key={label}
            onPress={() => onChange(index)}
            accessibilityRole="tab"
            accessibilityLabel={label}
            accessibilityState={{ selected: active }}
            style={({ pressed }) => [styles.segment, active && styles.segmentActive, pressedStyle(pressed)]}
          >
            <Txt v="button" color={active ? C.text : C.textMuted} numberOfLines={1} adjustsFontSizeToFit>
              {label}
            </Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

/** One choice among several: a scrolling strip, or wrapped on several lines in forms. */
export function AqaChips({
  options,
  value,
  onChange,
  label,
  wrap = false,
}: {
  options: Array<{ key: string; label: string }>;
  value: string;
  onChange: (key: string) => void;
  label: string;
  wrap?: boolean;
}) {
  const chips = options.map((option) => {
    const active = option.key === value;
    return (
      <Pressable
        key={option.key}
        onPress={() => onChange(option.key)}
        hitSlop={{ top: 4, bottom: 4 }}
        accessibilityRole="radio"
        accessibilityLabel={option.label}
        accessibilityState={{ checked: active }}
        style={({ pressed }) => [styles.chip, active && styles.chipActive, pressedStyle(pressed)]}
      >
        <Txt v="label" color={active ? C.primary : C.text}>
          {option.label}
        </Txt>
      </Pressable>
    );
  });
  if (wrap) {
    return (
      <View style={styles.chipWrap} accessibilityRole="radiogroup" accessibilityLabel={label}>
        {chips}
      </View>
    );
  }
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ flexGrow: 0 }}
      contentContainerStyle={styles.chipStrip}
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
    >
      {chips}
    </ScrollView>
  );
}

export function LanguageSwitch() {
  const { locale, setLocale, t } = useCoachStore();
  // Each language is named in that language, so screen readers announce it correctly.
  const langs: Array<{ code: SupportedLocale; label: string; spoken: string }> = [
    { code: "fr", label: "FR", spoken: "Français" },
    { code: "en", label: "EN", spoken: "English" },
    { code: "ar", label: "AR", spoken: "العربية" },
  ];
  return (
    <View style={styles.row} accessibilityRole="radiogroup" accessibilityLabel={t("common.language")}>
      {langs.map((item) => {
        const active = locale === item.code;
        return (
          <Pressable
            key={item.code}
            onPress={() => void setLocale(item.code)}
            accessibilityRole="radio"
            accessibilityLabel={item.spoken}
            accessibilityState={{ checked: active }}
            style={({ pressed }) => [styles.lang, active && styles.segmentActive, pressedStyle(pressed)]}
          >
            <Txt v="button" color={active ? C.text : C.textMuted}>
              {item.label}
            </Txt>
          </Pressable>
        );
      })}
    </View>
  );
}

export function AqaField({
  label,
  error,
  inputRef,
  trailing,
  style,
  ...input
}: TextInputProps & {
  label: string;
  error?: string | null;
  inputRef?: React.Ref<React.ComponentRef<typeof TextInput>>;
  trailing?: React.ReactNode;
}) {
  const { isRtl } = useCoachStore();
  const [focused, setFocused] = useState(false);
  const locked = input.editable === false;
  return (
    <View style={styles.flexField}>
      <Txt v="label" color={C.textMuted} style={{ marginBottom: 6 }}>
        {label}
      </Txt>
      <View
        style={[
          styles.inputBox,
          focused && { borderColor: C.primary },
          error ? { borderColor: C.danger } : null,
          locked && { backgroundColor: "transparent", borderColor: C.border },
        ]}
      >
        <TextInput
          ref={inputRef}
          accessibilityLabel={label}
          placeholderTextColor={C.textMuted}
          selectionColor={C.primary}
          cursorColor={C.primary}
          {...input}
          onFocus={(e) => {
            setFocused(true);
            input.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            input.onBlur?.(e);
          }}
          style={[
            styles.input,
            { fontFamily: aqaType("body", isRtl).fontFamily },
            isRtl && { textAlign: "right" },
            input.multiline && styles.inputMultiline,
            locked && { color: C.textMuted },
            style,
          ]}
        />
        {trailing}
      </View>
      {error ? (
        <Txt v="meta" color={C.danger} accessibilityLiveRegion="polite" style={{ marginTop: 4 }}>
          {error}
        </Txt>
      ) : null}
    </View>
  );
}

export function AqaSearch({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  const { t, isRtl } = useCoachStore();
  return (
    <View style={[styles.inputBox, styles.search]}>
      <Icon name="search" />
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={C.textMuted}
        selectionColor={C.primary}
        cursorColor={C.primary}
        accessibilityLabel={placeholder}
        returnKeyType="search"
        autoCorrect={false}
        style={[styles.input, { paddingHorizontal: 0, fontFamily: aqaType("body", isRtl).fontFamily }, isRtl && { textAlign: "right" }]}
      />
      {value ? (
        <AqaIconButton icon="close-circle" color={C.textMuted} label={t("common.clear_search")} onPress={() => onChange("")} />
      ) : null}
    </View>
  );
}

// Content -----------------------------------------------------------------------------------------

export function AqaSection({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <View style={styles.section}>
      <View style={[styles.row, { minHeight: 32 }]}>
        <Txt v="heading" accessibilityRole="header" style={styles.flex}>
          {title}
        </Txt>
        {aside}
      </View>
      {children}
    </View>
  );
}

/** One line of a list, with a hairline under it. */
export function AqaRow({
  children,
  onPress,
  accessibilityLabel,
  accessibilityHint,
  style,
}: {
  children: React.ReactNode;
  onPress?: () => void;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
}) {
  if (!onPress) return <View style={[styles.listRow, style]}>{children}</View>;
  return (
    <Pressable
      onPress={onPress}
      android_ripple={{ color: C.rippleLight }}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      style={({ pressed }) => [styles.listRow, pressedStyle(pressed), style]}
    >
      {children}
    </Pressable>
  );
}

export function AqaTag({ label, tone = "neutral" }: { label: string; tone?: "neutral" | "primary" | "success" | "warning" | "danger" }) {
  const color = { neutral: C.textMuted, primary: C.primary, success: C.success, warning: C.warning, danger: C.danger }[tone];
  return (
    <View style={[styles.tag, { borderColor: tone === "neutral" ? C.borderStrong : color }]}>
      <Txt v="tiny" color={color}>
        {label}
      </Txt>
    </View>
  );
}

export function AqaStats({ items }: { items: Array<{ value: string | number; label: string; color?: string }> }) {
  return (
    <View style={styles.stats}>
      {items.map((item, index) => (
        <View key={item.label} style={[styles.stat, index > 0 && styles.statDivider]} accessible accessibilityLabel={`${item.label}: ${item.value}`}>
          <Txt v="stat" color={item.color} numberOfLines={1} adjustsFontSizeToFit style={styles.numbers}>
            {item.value}
          </Txt>
          <Txt v="tiny" color={C.textMuted} numberOfLines={1}>
            {item.label}
          </Txt>
        </View>
      ))}
    </View>
  );
}

export function AqaEmpty({ icon, text, children }: { icon: AqaIconName; text: string; children?: React.ReactNode }) {
  return (
    <View style={styles.empty}>
      <Icon name={icon} size={40} color={C.borderStrong} />
      <Txt color={C.textMuted} style={{ textAlign: "center" }}>
        {text}
      </Txt>
      {children}
    </View>
  );
}

export function AqaLoading() {
  const { t } = useCoachStore();
  return (
    <View style={styles.centered} accessible accessibilityLabel={t("common.loading")}>
      <ActivityIndicator size="large" color={C.primary} />
    </View>
  );
}

export function AqaLoadError({ text, onRetry }: { text: string; onRetry: () => void }) {
  const { t } = useCoachStore();
  return (
    <View style={styles.centered}>
      <AqaEmpty icon="cloud-offline-outline" text={text}>
        <AqaButton label={t("common.retry")} icon="refresh" onPress={onRetry} style={{ marginTop: 8, minWidth: 200 }} />
      </AqaEmpty>
    </View>
  );
}

export function AqaNotice({ icon, text, tone }: { icon: AqaIconName; text: string; tone: "warning" | "danger" }) {
  const color = tone === "danger" ? C.danger : C.warning;
  return (
    <View
      style={[styles.notice, { backgroundColor: tone === "danger" ? C.dangerSoft : C.warningSoft }]}
      accessibilityRole={tone === "danger" ? "alert" : "text"}
      accessibilityLiveRegion={tone === "danger" ? "assertive" : "polite"}
    >
      <Icon name={icon} color={color} />
      <Txt v="strong" color={color} style={styles.flex}>
        {text}
      </Txt>
    </View>
  );
}

// Swim progress -----------------------------------------------------------------------------------

/** Two halves: 0 to 100 technique in cyan, 100 to 200 elite in white. */
function StrokeTrack({ value, height }: { value: number; height: number }) {
  return (
    <View style={{ flexDirection: "row", gap: 2, height, alignSelf: "stretch" }}>
      <View style={styles.trackHalf}>
        <View style={{ height, width: `${Math.min(100, value)}%`, backgroundColor: C.primary }} />
      </View>
      <View style={styles.trackHalf}>
        <View style={{ height, width: `${Math.max(0, value - 100)}%`, backgroundColor: C.text }} />
      </View>
    </View>
  );
}

const clampBar = (value: number) => Math.max(0, Math.min(200, Math.round(value)));

/** The five strokes side by side, like the lanes of a pool. Tappable when `onSelect` is given. */
export function AqaStrokeLanes({
  bars,
  active,
  onSelect,
}: {
  bars: StrokeBars;
  active?: StrokeBarKey;
  onSelect?: (key: StrokeBarKey) => void;
}) {
  const { locale } = useCoachStore();
  const summary = AQA_STROKE_BARS.map((def) => `${getStrokeBarShortLabel(def, locale)} ${clampBar(bars[def.key] ?? 0)}%`).join(", ");
  return (
    <View
      style={styles.lanes}
      accessible={!onSelect}
      accessibilityLabel={onSelect ? undefined : summary}
      accessibilityRole={onSelect ? "tablist" : undefined}
    >
      {AQA_STROKE_BARS.map((def) => {
        const value = clampBar(bars[def.key] ?? 0);
        const selected = Boolean(onSelect) && def.key === active;
        const content = (
          <>
            <Txt v="button" color={selected ? C.primary : C.text} style={styles.numbers}>
              {value}
            </Txt>
            <StrokeTrack value={value} height={5} />
            <Txt v="tiny" color={selected ? C.primary : C.textMuted} numberOfLines={1} adjustsFontSizeToFit>
              {getStrokeBarShortLabel(def, locale)}
            </Txt>
          </>
        );
        return onSelect ? (
          <Pressable
            key={def.key}
            onPress={() => onSelect(def.key)}
            accessibilityRole="tab"
            accessibilityLabel={`${getStrokeBarLabel(def, locale)} ${value}%`}
            accessibilityState={{ selected }}
            style={({ pressed }) => [styles.lane, styles.laneButton, selected && styles.laneActive, pressedStyle(pressed)]}
          >
            {content}
          </Pressable>
        ) : (
          <View key={def.key} style={styles.lane}>
            {content}
          </View>
        );
      })}
    </View>
  );
}

const STEPS = [-10, -5, 5, 10, 25];
const PRESETS = [0, 50, 100, 150, 200];

/** Pick a stroke, then move it. `detailed` adds the stroke's full name, zone and quick values. */
export function AqaStrokeEditor({
  bars,
  active,
  onSelect,
  onChange,
  readOnly = false,
  detailed = false,
}: {
  bars: StrokeBars;
  active: StrokeBarKey;
  onSelect: (key: StrokeBarKey) => void;
  onChange: (key: StrokeBarKey, value: number) => void;
  readOnly?: boolean;
  detailed?: boolean;
}) {
  const { locale, t } = useCoachStore();
  const def = AQA_STROKE_BARS.find((b) => b.key === active) ?? AQA_STROKE_BARS[0];
  const value = clampBar(bars[def.key] ?? 0);
  const name = getStrokeBarLabel(def, locale);
  return (
    <View style={{ gap: T.spacing.xs }}>
      <AqaStrokeLanes bars={bars} active={active} onSelect={onSelect} />

      {detailed ? (
        <View style={styles.strokeDetail}>
          <View style={styles.row}>
            <AqaBadgeImage asset={def.asset} size={56} />
            <View style={styles.flex}>
              <Txt v="name">{name}</Txt>
              <Txt v="meta" color={C.textMuted}>
                {value > 100 ? t("stroke.zone_elite") : t("stroke.zone_tech")}
              </Txt>
            </View>
            <Txt v="hero" color={value > 100 ? C.text : C.primary} style={styles.numbers} accessibilityLabel={`${value}%`}>
              {value}
            </Txt>
          </View>
          <StrokeTrack value={value} height={12} />
          <View style={[styles.row, { justifyContent: "space-between" }]}>
            <Txt v="tiny" color={C.textMuted}>0</Txt>
            <Txt v="tiny" color={C.textMuted}>100</Txt>
            <Txt v="tiny" color={C.textMuted}>200</Txt>
          </View>
        </View>
      ) : null}

      {!readOnly ? (
        <View style={styles.stepRow}>
          {STEPS.map((delta) => (
            <Pressable
              key={delta}
              onPress={() => onChange(def.key, clampBar(value + delta))}
              accessibilityRole="button"
              accessibilityLabel={`${name} ${delta > 0 ? `+${delta}` : delta}%`}
              android_ripple={{ color: C.rippleLight }}
              style={({ pressed }) => [styles.step, pressedStyle(pressed)]}
            >
              <Txt v="button" style={styles.numbers}>
                {delta > 0 ? `+${delta}` : `−${-delta}`}
              </Txt>
            </Pressable>
          ))}
        </View>
      ) : null}

      {!readOnly && detailed ? (
        <View style={styles.stepRow}>
          {PRESETS.map((preset) => {
            const selected = value === preset;
            return (
              <Pressable
                key={preset}
                onPress={() => onChange(def.key, preset)}
                accessibilityRole="button"
                accessibilityLabel={`${name} ${preset}%`}
                accessibilityState={{ selected }}
                style={({ pressed }) => [styles.preset, selected && styles.chipActive, pressedStyle(pressed)]}
              >
                <Txt v="label" color={selected ? C.primary : C.textMuted} style={styles.numbers}>
                  {preset}%
                </Txt>
              </Pressable>
            );
          })}
        </View>
      ) : null}
    </View>
  );
}

/** Five-axis radar drawn with plain views. The outer edge is 100%; above it the number tells. */
export function AqaRadar({ bars }: { bars: StrokeBars }) {
  const { locale } = useCoachStore();
  const size = 248;
  const center = size / 2;
  const radius = 88;
  const at = (index: number, ratio: number) => {
    const angle = -Math.PI / 2 + (index * 2 * Math.PI) / 5;
    return { x: center + radius * ratio * Math.cos(angle), y: center + radius * ratio * Math.sin(angle) };
  };
  const edge = (from: { x: number; y: number }, to: { x: number; y: number }, color: string, width: number, key: string) => {
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    return (
      <View
        key={key}
        style={{
          position: "absolute",
          left: (from.x + to.x) / 2 - length / 2,
          top: (from.y + to.y) / 2 - width / 2,
          width: length,
          height: width,
          backgroundColor: color,
          transform: [{ rotate: `${Math.atan2(to.y - from.y, to.x - from.x)}rad` }],
        }}
      />
    );
  };
  const values = AQA_STROKE_BARS.map((def) => clampBar(bars[def.key] ?? 0));
  const shape = values.map((value, i) => at(i, Math.max(0.06, Math.min(1, value / 100))));

  return (
    // Absolute left / top positions: the drawing must not mirror in Arabic.
    <View
      style={{ width: size, height: size, alignSelf: "center", direction: "ltr" }}
      accessible
      accessibilityRole="image"
      accessibilityLabel={AQA_STROKE_BARS.map((def, i) => `${getStrokeBarShortLabel(def, locale)} ${values[i]}%`).join(", ")}
    >
      {[0.5, 1].flatMap((ring) => values.map((_, i) => edge(at(i, ring), at((i + 1) % 5, ring), C.border, 1, `r${ring}${i}`)))}
      {values.map((_, i) => edge({ x: center, y: center }, at(i, 1), C.border, 1, `s${i}`))}
      {shape.map((point, i) => edge(point, shape[(i + 1) % 5], C.primary, 3, `v${i}`))}
      {shape.map((point, i) => (
        <View key={`d${i}`} style={[styles.radarDot, { left: point.x - 5, top: point.y - 5 }]} />
      ))}
      {AQA_STROKE_BARS.map((def, i) => {
        const p = at(i, 1.36);
        return (
          <View key={def.key} style={[styles.radarLabel, { left: p.x - 38, top: p.y - 10 }]}>
            <Txt v="label" color={C.textMuted} numberOfLines={1}>
              {getStrokeBarShortLabel(def, locale)}
            </Txt>
          </View>
        );
      })}
    </View>
  );
}

// Pickers shared by the session and the evaluation form ---------------------------------------------

export function AqaBadgePicker({
  value,
  onChange,
}: {
  value: string | null;
  onChange: (key: string | null, label: string | null) => void;
}) {
  const { locale } = useCoachStore();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 4 }} style={styles.bleed}>
      {AQA_OFFICIAL_BADGES.map((badge) => {
        const selected = value === badge.key;
        const label = getBadgeLabel(badge, locale);
        return (
          <Pressable
            key={badge.key}
            onPress={() => onChange(selected ? null : badge.key, selected ? null : label)}
            accessibilityRole="radio"
            accessibilityLabel={label}
            accessibilityState={{ checked: selected }}
            style={({ pressed }) => [styles.badge, selected && styles.badgeActive, pressedStyle(pressed)]}
          >
            <AqaBadgeImage asset={badge.asset} size={76} />
            <Txt v="tiny" color={selected ? C.primary : C.textMuted} numberOfLines={2} style={{ textAlign: "center" }}>
              {label}
            </Txt>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

export function AqaHonorPicker({
  value,
  onChange,
  month,
  year,
}: {
  value: HonorBadgeType | null;
  onChange: (next: HonorBadgeType | null) => void;
  month: { locked: boolean; winner: string | null };
  year: { locked: boolean; winner: string | null };
}) {
  const { t } = useCoachStore();
  const options = [
    { type: "swimmer_of_the_month", title: t("suivi.honor_month"), ...month },
    { type: "swimmer_of_the_year", title: t("suivi.honor_year"), ...year },
  ] as const;
  return (
    <View>
      {options.map(({ type, title, locked, winner }) => {
        const selected = value === type;
        return (
          <Pressable
            key={type}
            disabled={locked}
            onPress={() => onChange(selected ? null : type)}
            accessibilityRole="checkbox"
            accessibilityLabel={title}
            accessibilityState={{ disabled: locked, checked: selected }}
            style={({ pressed }) => [styles.honor, pressedStyle(pressed)]}
          >
            <Icon
              name={locked ? "lock-closed" : selected ? "checkbox" : "square-outline"}
              size={T.icon.lg}
              color={selected ? C.primary : C.textMuted}
            />
            <View style={styles.flex}>
              <Txt v="strong" color={locked ? C.textMuted : C.text}>
                {title}
              </Txt>
              <Txt v="meta" color={C.textMuted}>
                {locked
                  ? winner
                    ? t("honor.elected", { name: winner })
                    : t("honor.locked")
                  : selected
                    ? t("honor.selected")
                    : t("honor.propose")}
              </Txt>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  flexField: { flexGrow: 1, flexShrink: 1 },
  row: { flexDirection: "row", alignItems: "center", gap: T.spacing.sm },
  pair: { flexDirection: "row", gap: T.spacing.xs, marginTop: T.spacing.sm },
  numbers: { fontVariant: ["tabular-nums"] },
  scope: {
    flexDirection: "row",
    alignItems: "center",
    gap: T.spacing.xs,
    minHeight: T.touch.min,
    paddingHorizontal: T.spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
  },
  screen: { flex: 1, backgroundColor: C.background },
  centered: { flex: 1, alignItems: "center", justifyContent: "center", padding: T.spacing.lg },
  iconButton: { width: 44, height: T.touch.min, alignItems: "center", justifyContent: "center" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    minHeight: 60,
    paddingStart: 4,
    paddingEnd: GUTTER - 4,
    paddingBottom: 4,
  },
  tabHeader: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 68,
    paddingStart: GUTTER,
    paddingEnd: 6,
    paddingVertical: 6,
  },
  dot: {
    position: "absolute",
    top: 11,
    end: 8,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: C.warning,
    borderWidth: 2,
    borderColor: C.background,
  },
  count: {
    position: "absolute",
    top: 5,
    end: 3,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: C.warning,
  },
  notice: {
    flexDirection: "row",
    alignItems: "center",
    gap: T.spacing.xs,
    minHeight: T.touch.min,
    paddingHorizontal: GUTTER,
    paddingVertical: T.spacing.xs,
  },
  sheetBackdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0, 0, 0, 0.7)" },
  sheet: {
    maxHeight: "86%",
    backgroundColor: C.surface,
    borderTopWidth: 1,
    borderTopColor: C.borderStrong,
    paddingHorizontal: GUTTER,
    paddingTop: T.spacing.xs,
  },
  sheetItem: { gap: 2, paddingVertical: T.spacing.sm, borderBottomWidth: 1, borderBottomColor: C.border },
  bottomBar: {
    flexDirection: "row",
    gap: T.spacing.xs,
    paddingHorizontal: GUTTER,
    paddingTop: T.spacing.sm,
    backgroundColor: C.background,
    borderTopWidth: 1,
    borderTopColor: C.border,
  },
  button: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: T.spacing.xs,
    borderRadius: T.radii.sm,
    paddingVertical: 4,
    overflow: "hidden",
  },
  buttonText: { textAlign: "center", flexShrink: 1 },
  segmented: { flexDirection: "row", paddingHorizontal: GUTTER, borderBottomWidth: 1, borderBottomColor: C.border },
  segment: {
    flex: 1,
    minHeight: T.touch.min,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
    borderBottomWidth: 3,
    borderBottomColor: "transparent",
  },
  segmentActive: { borderBottomColor: C.primary },
  lang: {
    minWidth: 44,
    minHeight: T.touch.min,
    alignItems: "center",
    justifyContent: "center",
    borderBottomWidth: 3,
    borderBottomColor: "transparent",
  },
  chipStrip: { gap: T.spacing.xs, paddingHorizontal: GUTTER, paddingVertical: T.spacing.xs },
  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: T.spacing.xs },
  chip: {
    minHeight: 40,
    justifyContent: "center",
    paddingHorizontal: 14,
    borderRadius: T.radii.sm,
    borderWidth: 1,
    borderColor: "transparent",
    backgroundColor: C.surfaceControl,
  },
  chipActive: { backgroundColor: C.surfaceSelected, borderColor: C.primary },
  inputBox: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: T.touch.button,
    borderRadius: T.radii.sm,
    borderWidth: 1,
    borderColor: C.borderStrong,
    backgroundColor: C.surface,
  },
  input: { flex: 1, minWidth: 0, minHeight: T.touch.min, paddingHorizontal: 14, paddingVertical: 8, color: C.text, fontSize: 16 },
  inputMultiline: { minHeight: 96, paddingVertical: 12, textAlignVertical: "top" },
  search: { marginHorizontal: GUTTER, marginTop: T.spacing.xs, paddingStart: 12, gap: T.spacing.xs },
  section: { gap: T.spacing.sm, paddingHorizontal: GUTTER, paddingTop: T.spacing.lg, paddingBottom: T.spacing.xs },
  listRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: T.spacing.sm,
    minHeight: 64,
    paddingHorizontal: GUTTER,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: C.border,
  },
  tag: { alignSelf: "flex-start", borderWidth: 1, borderRadius: T.radii.sm, paddingHorizontal: 6 },
  stats: { flexDirection: "row", borderTopWidth: 1, borderBottomWidth: 1, borderColor: C.border },
  stat: { flex: 1, alignItems: "center", paddingVertical: T.spacing.xs, paddingHorizontal: 4 },
  statDivider: { borderStartWidth: 1, borderStartColor: C.border },
  empty: { alignItems: "center", gap: T.spacing.sm, paddingHorizontal: T.spacing.xl, paddingVertical: 48 },
  trackHalf: { flex: 1, backgroundColor: C.border, overflow: "hidden" },
  lanes: { flexDirection: "row", gap: 6 },
  lane: { flex: 1, alignItems: "center", gap: 3 },
  laneButton: {
    minHeight: 64,
    justifyContent: "center",
    paddingHorizontal: 6,
    borderRadius: T.radii.sm,
    borderWidth: 1,
    borderColor: "transparent",
    backgroundColor: C.surface,
  },
  laneActive: { backgroundColor: C.surfaceSelected, borderColor: C.primary },
  strokeDetail: { gap: T.spacing.xs, paddingVertical: T.spacing.sm },
  stepRow: { flexDirection: "row", gap: 6 },
  step: {
    flex: 1,
    minHeight: T.touch.min,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: T.radii.sm,
    backgroundColor: C.surfaceControl,
    overflow: "hidden",
  },
  preset: {
    flex: 1,
    minHeight: T.touch.min,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: T.radii.sm,
    borderWidth: 1,
    borderColor: C.border,
  },
  radarDot: { position: "absolute", width: 10, height: 10, borderRadius: 5, backgroundColor: C.primary },
  radarLabel: { position: "absolute", width: 76, alignItems: "center" },
  // Lets a horizontal strip run to the screen edges from inside a padded section.
  bleed: { flexGrow: 0, marginHorizontal: -GUTTER, paddingHorizontal: GUTTER - 4 },
  badge: { width: 96, alignItems: "center", gap: 4, padding: 6, borderRadius: T.radii.sm, borderWidth: 1, borderColor: "transparent" },
  badgeActive: { backgroundColor: C.surfaceSelected, borderColor: C.primary },
  honor: {
    flexDirection: "row",
    alignItems: "center",
    gap: T.spacing.sm,
    minHeight: 60,
    borderTopWidth: 1,
    borderTopColor: C.border,
  },
});
