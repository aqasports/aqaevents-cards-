import type { NextRequest } from "next/server";
import { logger } from "@/lib/logger";
import { memberRefreshRequestSchema } from "@/lib/member-contract";
import {
  memberError,
  memberJson,
  readJsonBody,
  rotateMemberAuthSession,
} from "@/lib/member-auth";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const parsed = memberRefreshRequestSchema.safeParse(await readJsonBody(request));
  if (!parsed.success) return memberError("UNAUTHORIZED", 401);

  try {
    const result = await rotateMemberAuthSession(parsed.data.refreshToken);
    if (!result.ok) return memberError(result.error, result.status);
    return memberJson(result.data);
  } catch (err) {
    logger.error("[members/auth/refresh] failed:", err);
    return memberError("SERVER_ERROR", 500);
  }
}
