import type { NextRequest } from "next/server";
import { logger } from "@/lib/logger";
import { memberLogoutRequestSchema } from "@/lib/member-contract";
import {
  memberJson,
  readJsonBody,
  revokeMemberAuthSession,
} from "@/lib/member-auth";

export const dynamic = "force-dynamic";

/** Ends this device's session. Always answers ok, so it never reveals whether a token existed. */
export async function POST(request: NextRequest) {
  const parsed = memberLogoutRequestSchema.safeParse(await readJsonBody(request));
  if (parsed.success) {
    try {
      await revokeMemberAuthSession(parsed.data.refreshToken);
    } catch (err) {
      logger.error("[members/auth/logout] failed:", err);
    }
  }
  return memberJson({ ok: true });
}
