import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { hashRefreshToken, verifyCoachJwt } from "@/lib/coach-auth";
import { logger } from "@/lib/logger";

export const dynamic = "force-dynamic";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Requested-With, Accept",
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: corsHeaders });
}

export async function POST(req: NextRequest) {
  try {
    // The access token lasts 15 minutes, so most sign-outs are recognised by the refresh token.
    const body = (await req.json().catch(() => null)) as { refreshToken?: unknown } | null;
    if (typeof body?.refreshToken === "string" && body.refreshToken.length > 0) {
      await prisma.coachAuthSession.updateMany({
        where: { refreshTokenHash: hashRefreshToken(body.refreshToken), revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }

    const authHeader = req.headers.get("authorization");
    if (authHeader && authHeader.startsWith("Bearer ")) {
      const token = authHeader.slice(7).trim();
      const payload = verifyCoachJwt(token);
      if (payload?.sessionId) {
        await prisma.coachAuthSession.updateMany({
          where: { id: payload.sessionId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
    }

    return NextResponse.json({ success: true }, { headers: corsHeaders });
  } catch (err) {
    logger.error("Coach logout error:", err);
    return NextResponse.json({ success: true }, { headers: corsHeaders });
  }
}
