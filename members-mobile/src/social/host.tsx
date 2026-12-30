/**
 * What the shared social screens need from this app. The other files of this folder are the same in
 * coach-mobile and members-mobile (src/lib/social-copy.test.ts checks it); only this one differs.
 */
import React from "react";
import { ActivityIndicator, Pressable, StyleSheet, type StyleProp, type ViewStyle } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { MemberApiError, memberApiClient, newMutationId } from "../api/client";
import { AqaIslandButton, AqaLogoMark, AqaScreenHeader, Txt, type AqaIconName } from "../components/AqaUi";
import { useMemberStore } from "../state/MemberStore";
import { AqaTokens, aqaColors, aqaType } from "../theme/tokens";
import type { Failure } from "./store";

export { AqaScreenHeader as ScreenHeader, Txt, aqaType };
export type IconName = AqaIconName;
export const C = aqaColors;
export const S = AqaTokens.spacing;
export const R = AqaTokens.radii;

/** Route of the posts: `${FEED_ROUTE}/<id>`, `/watch` and `/photos`. */
export const FEED_ROUTE = "/news";
const API = "/api/members";

export function useHost() {
  const { locale, isRtl } = useMemberStore();
  return { locale, isRtl };
}

export function request(path: string, options?: { method?: "GET" | "POST"; body?: unknown }): Promise<unknown> {
  return memberApiClient.request(`${API}${path}`, options);
}

export const newId = (_prefix: string) => newMutationId();

export function failureOf(err: unknown): Failure {
  if (!(err instanceof MemberApiError)) return "error";
  if (err.isNetworkError) return "offline";
  if (err.status === 404) return "gone";
  return err.status === 429 ? "limit" : "error";
}

export function Icon({ name, size = AqaTokens.icon.md, color = C.textMuted }: { name: IconName; size?: number; color?: string }) {
  return <Ionicons name={name} size={size} color={color} accessible={false} />;
}

export function Button({
  kind = "primary",
  ...rest
}: {
  label: string;
  onPress: () => void;
  kind?: "primary" | "secondary" | "danger";
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  return <AqaIslandButton {...rest} secondary={kind === "secondary"} danger={kind === "danger"} />;
}

export function IconButton({
  icon,
  label,
  onPress,
  color = C.text,
  busy = false,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  color?: string;
  busy?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={busy}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy, disabled: busy }}
      android_ripple={{ color: C.rippleLight, borderless: true }}
      style={({ pressed }) => [styles.iconButton, pressed && { opacity: 0.7 }]}
    >
      {busy ? <ActivityIndicator size="small" color={C.primary} /> : <Icon name={icon} size={AqaTokens.icon.lg} color={color} />}
    </Pressable>
  );
}

export function StaffMark({ size, style }: { size: number; style?: StyleProp<ViewStyle> }) {
  return <AqaLogoMark height={size * 0.8} style={style} />;
}

const styles = StyleSheet.create({
  iconButton: { width: AqaTokens.touch.min, height: AqaTokens.touch.min, alignItems: "center", justifyContent: "center" },
});
