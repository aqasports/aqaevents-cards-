import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { checkAndIncrement, getClientIp } from "@/lib/rate-limit";
import { logger } from "@/lib/logger";
import {
  formatSwimLeadNotes,
  normalizeSwimCategory,
  parseSwimLeadNotes,
} from "@/lib/swim-lead-details";

export const dynamic = "force-dynamic";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export async function OPTIONS() {
  return NextResponse.json({}, { headers: corsHeaders });
}

function clean(value: unknown): string {
  return String(value ?? "").trim().slice(0, 120);
}

// Step 1 of the website registration: keep the contact of visitors who never finish.
export async function POST(request: NextRequest) {
  const { limited } = await checkAndIncrement(
    `public-inscriptions-partial:${getClientIp(request)}`,
    { windowMs: 60_000, max: 30 }
  );

  if (limited) {
    return NextResponse.json(
      { error: "Too many requests" },
      { status: 429, headers: corsHeaders }
    );
  }

  try {
    const body = await request.json();
    const fullName = clean(body.fullName);
    const phone = clean(body.phone);

    if (!fullName || phone.length < 8) {
      return NextResponse.json(
        { error: "Full name and phone are required" },
        { status: 400, headers: corsHeaders }
      );
    }

    const existing = await prisma.swimLead.findFirst({
      where: { phone, status: { in: ["incomplete", "pending", "called"] } },
      orderBy: { createdAt: "desc" },
    });

    // A lead the team already has is never touched by this public endpoint.
    if (!existing || existing.status === "incomplete") {
      const data = {
        fullName,
        phone,
        category: normalizeSwimCategory(clean(body.category)),
        notes: formatSwimLeadNotes({
          equipment: { hasPack: false, articles: [] },
          demographics: {
            city: clean(body.city) || null,
            age: Number(body.age) || null,
            whatsapp: clean(body.whatsapp) || null,
            channel: clean(body.channel) || null,
            memberType: "new",
          },
          userNotes: existing ? parseSwimLeadNotes(existing.notes).userNotes : null,
        }),
      };

      if (existing) {
        await prisma.swimLead.update({ where: { id: existing.id }, data });
      } else {
        // formula is empty, not null: the admin lead list reads it as a string
        await prisma.swimLead.create({
          data: { ...data, formula: "", status: "incomplete" },
        });
      }
    }

    // Same answer in every case, so the response never reveals whether a phone is known.
    return NextResponse.json({ success: true }, { status: 201, headers: corsHeaders });
  } catch (err: unknown) {
    logger.error("POST /api/public/inscriptions/partial error:", err);
    return NextResponse.json(
      { error: "Failed to save lead" },
      { status: 500, headers: corsHeaders }
    );
  }
}
