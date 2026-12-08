export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import { requireAdminSession } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { aggregateSalesStats } from "@/lib/swim-equipment";
import StoreClient from "./store-client";

export default async function StoreHubPage() {
  const { session, error } = await requireAdminSession();
  if (error || !session) {
    redirect("/admin/login");
  }

  try {
    const [
      storeProductsCount,
      swimArticlesCount,
      swimSales,
      swimLeads,
      swimMembers,
    ] = await Promise.all([
      prisma.product.count({ where: { active: true } }),
      prisma.swimEquipmentArticle.count({ where: { active: true } }),
      prisma.swimEquipmentSale.findMany({
        select: {
          article: true,
          sellPrice: true,
          costPrice: true,
          quantity: true,
          soldAt: true,
          notes: true,
        },
      }),
      prisma.swimLead.findMany({
        where: { status: { not: "incomplete" } },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          fullName: true,
          phone: true,
          email: true,
          category: true,
          level: true,
          status: true,
          createdAt: true,
          notes: true,
        },
      }),
      prisma.swimMember.findMany({
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          swimId: true,
          fullName: true,
          phone: true,
          category: true,
          level: true,
          formula: true,
          duration: true,
          group: {
            select: {
              id: true,
              name: true,
            },
          },
        },
      }),
    ]);

    // Online orders count only once their money is received (sale-money.ts).
    const { totalUnitsSold: gearUnitsSold, totalProfit: gearNetProfit } = aggregateSalesStats(swimSales);

    const serializedLeads = swimLeads.map((lead) => ({
      id: lead.id,
      fullName: lead.fullName,
      phone: lead.phone,
      email: lead.email,
      category: lead.category ?? "homme",
      level: lead.level ?? "beginner",
      status: lead.status,
      createdAt: lead.createdAt.toISOString(),
      notes: lead.notes,
    }));

    return (
      <StoreClient
        storeProductsCount={storeProductsCount}
        swimArticlesCount={swimArticlesCount}
        gearUnitsSold={gearUnitsSold}
        gearNetProfit={gearNetProfit}
        rawLeads={serializedLeads}
        swimMembers={swimMembers}
      />
    );
  } catch (error) {
    console.error("[StoreHubPage] Failed to load store metrics:", error);
    return (
      <StoreClient
        storeProductsCount={0}
        swimArticlesCount={0}
        gearUnitsSold={0}
        gearNetProfit={0}
        rawLeads={[]}
        swimMembers={[]}
      />
    );
  }
}
