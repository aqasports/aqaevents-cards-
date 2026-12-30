/**
 * What the shared social screens need from this app. The other files of this folder are the same in
 * coach-mobile and members-mobile (src/lib/social-copy.test.ts checks it); only this one differs.
 */
import React from "react";
import { Image, type StyleProp, type ViewStyle } from "react-native";
import { coachApiClient, CoachApiError } from "../api/client";
import { AQA_IMAGES } from "../assets/badges";
import { AqaButton, AqaIconButton, AqaScreenHeader, Icon, Txt, type AqaIconName } from "../components/AqaUi";
import { useCoachStore } from "../state/CoachStore";
import { createMutationId } from "../sync/outbox";
import { AqaTokens, aqaColors, aqaType } from "../theme/tokens";
import type { Failure } from "./store";

export { AqaButton as Button, AqaIconButton as IconButton, AqaScreenHeader as ScreenHeader, Icon, Txt, aqaType };
export type IconName = AqaIconName;
export const C = aqaColors;
export const S = AqaTokens.spacing;
export const R = AqaTokens.radii;

/** Route of the posts: `${FEED_ROUTE}/<id>`, `/watch` and `/photos`. */
export const FEED_ROUTE = "/feed";
const API = "/api/coach";

export function useHost() {
  const { locale, isRtl } = useCoachStore();
  return { locale, isRtl };
}

export function request(path: string, options?: { method?: "GET" | "POST"; body?: unknown }): Promise<unknown> {
  return coachApiClient.request(`${API}${path}`, options);
}

export const newId = createMutationId;

export function failureOf(err: unknown): Failure {
  if (!(err instanceof CoachApiError)) return "error";
  if (err.isNetworkError) return "offline";
  if (err.status === 404) return "gone";
  if (err.status === 429) return "limit";
  return err.code === "MEDIA_NOT_READY" ? "media" : "error";
}

export function StaffMark({ size, style }: { size: number; style?: StyleProp<ViewStyle> }) {
  return <Image source={AQA_IMAGES.coachLogo} style={[{ width: size, height: size }, style as object]} resizeMode="contain" accessible={false} />;
}
