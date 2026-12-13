import { NextRequest } from "next/server";
import { productSaveRoute } from "@/lib/store-products";

export const dynamic = "force-dynamic";

/** POST: an edit of a product (super admin). */
export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return productSaveRoute(request, (await params).id);
}
