import { NextRequest, NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import { parseSwimLeadNotes, formatSwimLeadNotes } from "@/lib/swim-lead-details";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;

  const { searchParams } = new URL(request.url);
  const status = searchParams.get("status") || "all";
  const type = searchParams.get("type");

  try {
    const andFilters: Record<string, unknown>[] = [];
    // Unfinished (step 1 only) registrations show in their own tab, never in "all"
    andFilters.push({ status: status === "all" ? { not: "incomplete" } : status });
    if (type === "formation") {
      andFilters.push({ category: "formation" });
    } else if (type === "swim") {
      andFilters.push({
        OR: [{ category: { not: "formation" } }, { category: null }],
      });
    }
    const where = andFilters.length > 0 ? { AND: andFilters } : {};
    const leads = await prisma.swimLead.findMany({
      where,
      orderBy: { createdAt: "desc" },
    });

    const augmented = leads.map((lead) => ({
      ...lead,
      details: parseSwimLeadNotes(lead.notes),
    }));

    return NextResponse.json(augmented);
  } catch (err: unknown) {
    logger.error("GET admin swim leads error:", err);
    return NextResponse.json({ error: "Failed to fetch swim leads" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const { session, error } = await requireAdminSession();
  if (error || !session) return error;

  try {
    const body = await request.json();
    const {
      fullName,
      phone,
      email,
      birthDate,
      category,
      level,
      frequency,
      formula,
      duration,
      preferredDays,
      notes,
      whatsapp,
      city,
      age,
      goal,
      channel,
      articles,
      hasEquipmentPack,
      equipmentNotes,
      formation,
    } = body;

    if (!fullName || !phone) {
      return NextResponse.json({ error: "Full name and phone are required" }, { status: 400 });
    }

    const finalNotes = formatSwimLeadNotes({
      equipment: {
        hasPack: Boolean(hasEquipmentPack || (Array.isArray(articles) && articles.length > 0)),
        articles: Array.isArray(articles) ? articles : [],
        notes: equipmentNotes || null,
      },
      demographics: {
        city: city || null,
        age: age || null,
        whatsapp: whatsapp || null,
        channel: channel || "Admin Direct",
        goal: goal || null,
        timePref: preferredDays || null,
        memberType: "new",
      },
      formation: formation && typeof formation === "object" ? formation : undefined,
      userNotes: notes || null,
    });

    const lead = await prisma.swimLead.create({
      data: {
        fullName: fullName.trim(),
        phone: phone.trim(),
        email: email?.trim() || null,
        birthDate: birthDate ? new Date(birthDate) : null,
        category: category || "homme",
        level: level || "beginner",
        frequency: frequency || "1x",
        formula: formula || "G10",
        duration: duration || "3m",
        preferredDays: preferredDays || null,
        notes: finalNotes,
        status: "pending",
      },
    });

    return NextResponse.json(
      {
        ...lead,
        details: parseSwimLeadNotes(lead.notes),
      },
      { status: 201 }
    );
  } catch (err: unknown) {
    logger.error("POST admin swim lead error:", err);
    return NextResponse.json({ error: "Failed to create swim lead" }, { status: 500 });
  }
}
