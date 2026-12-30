import { NextRequest, NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/api-auth";
import { mediaSignRequestSchema } from "@/lib/feed-contract";
import { signUpload } from "@/lib/media-host";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" } as const;

/** Permission to send one file of a post straight from the ERP page to the media host. */
export async function POST(request: NextRequest) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;

  const parsed = mediaSignRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || parsed.data.purpose !== "post") {
    return NextResponse.json({ error: "Invalid request" }, { status: 400, headers: NO_STORE });
  }
  const signed = signUpload(parsed.data);
  if (!signed) {
    return NextResponse.json({ error: "The media account is not connected yet" }, { status: 503, headers: NO_STORE });
  }
  return NextResponse.json(signed, { headers: NO_STORE });
}
