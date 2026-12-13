import { NextRequest, NextResponse } from "next/server";
import { requireSuperAdminSession } from "@/lib/api-auth";
import { STORE_SLOW_TIMEOUT_MS, storeConfigured, storeFailure, storeFetch, storeNotConnected } from "@/lib/store-api";

export const dynamic = "force-dynamic";

const MAX_BYTES = 4 * 1024 * 1024;

/** What the first bytes say, whatever the file calls itself: the store serves it to everyone. */
function kindOf(bytes: Uint8Array) {
  const starts = (...magic: number[]) => magic.every((byte, i) => bytes[i] === byte);
  if (starts(0xff, 0xd8, 0xff)) return { ext: "jpg", type: "image/jpeg" };
  if (starts(0x89, 0x50, 0x4e, 0x47)) return { ext: "png", type: "image/png" };
  return null;
}

/** POST: one product photo (super admin). Answers its address in the store. */
export async function POST(request: NextRequest) {
  const { session, error } = await requireSuperAdminSession();
  if (error || !session) return error;
  if (!storeConfigured()) return storeNotConnected();

  const file = (await request.formData().catch(() => null))?.get("file");
  if (!file || typeof file === "string") return NextResponse.json({ error: "photo_type" }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: "photo_too_big" }, { status: 413 });
  const bytes = await file.arrayBuffer();
  const kind = kindOf(new Uint8Array(bytes));
  if (!kind) return NextResponse.json({ error: "photo_type" }, { status: 400 });

  const body = new FormData();
  body.append("files", new Blob([bytes], { type: kind.type }), `photo.${kind.ext}`);
  try {
    const { files } = await storeFetch<{ files: Array<{ url: string }> }>("/admin/uploads", {
      method: "POST",
      body,
      signal: AbortSignal.timeout(STORE_SLOW_TIMEOUT_MS),
    });
    return NextResponse.json({ url: files[0].url });
  } catch (err: unknown) {
    return storeFailure(err, "POST store upload");
  }
}
