export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import { requireAdminSession } from "@/lib/api-auth";
import { prisma } from "@/lib/prisma";
import { getCreditRate } from "@/lib/settings";
import { aggregateSalesStats } from "@/lib/swim-equipment";
import DashboardClient from "./dashboard-client";

export default async function AdminDashboardPage() {
  const { session, error } = await requireAdminSession();
  if (error || !session) {
    redirect("/admin/login");
  }

  try {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfThisMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const startOfThisYear = new Date(now.getFullYear(), 0, 1);

    // 1. Fetch Basic Counts and Aggregates across all 3 AQA ERP Filieres
    const [
      clientCount,
      activeClientCardsCount,
      todayRedemptions,
      totalCreditsSold,
      totalCreditsUsed,
      revenueTodayAggregate,
      revenueThisMonthAggregate,
      revenueThisYearAggregate,
      newClientsThisMonth,
      inactiveCardsCount,
      creditRate,
      // Filiere 1: AQA Sports Academy (AQA Swim)
      swimMembersCount,
      swimPendingLeadsCount,
      swimActiveGroupsCount,
      swimPaymentsAggregate,
      // Filiere 3: AQA Store
      storeProductsCount,
      swimGearArticlesCount,
      swimGearSales,
    ] = await Promise.all([
      prisma.client.count(),
      prisma.card.count({
        where: {
          status: "active",
          clientId: { not: null },
        },
      }),
      prisma.redemption.count({
        where: {
          redeemedAt: {
            gte: startOfToday,
          },
        },
      }),
      prisma.ledgerEntry.aggregate({
        where: { type: { in: ["CREDIT", "credit"] } },
        _sum: { delta: true },
      }),
      prisma.ledgerEntry.aggregate({
        where: { type: { in: ["DEBIT", "debit"] } },
        _sum: { delta: true },
      }),
      prisma.invoice.aggregate({
        where: { status: "paid", paidAt: { gte: startOfToday } },
        _sum: { amount: true },
      }),
      prisma.invoice.aggregate({
        where: { status: "paid", paidAt: { gte: startOfThisMonth } },
        _sum: { amount: true },
      }),
      prisma.invoice.aggregate({
        where: { status: "paid", paidAt: { gte: startOfThisYear } },
        _sum: { amount: true },
      }),
      prisma.client.count({
        where: { createdAt: { gte: startOfThisMonth } },
      }),
      prisma.card.count({
        where: {
          OR: [
            { status: "voided" },
            { clientId: null },
          ],
        },
      }),
      getCreditRate(),
      prisma.swimMember.count(),
      prisma.swimLead.count({ where: { status: "pending" } }),
      prisma.swimGroup.count({ where: { active: true } }),
      prisma.swimPayment.aggregate({ _sum: { amount: true } }),
      prisma.product.count({ where: { active: true } }),
      prisma.swimEquipmentArticle.count({ where: { active: true } }),
      prisma.swimEquipmentSale.findMany({
        select: { article: true, sellPrice: true, costPrice: true, quantity: true, soldAt: true, notes: true },
      }),
    ]);

    const creditsSold = Number((totalCreditsSold._sum.delta ?? 0).toFixed(2));
    const creditsUsed = Number(Math.abs(totalCreditsUsed._sum.delta ?? 0).toFixed(2));
    const creditsRemaining = Number((creditsSold - creditsUsed).toFixed(2));

    const revenueToday = revenueTodayAggregate._sum.amount ?? 0;
    const revenueThisMonth = revenueThisMonthAggregate._sum.amount ?? 0;
    const revenueThisYear = revenueThisYearAggregate._sum.amount ?? 0;

    const swimRevenueTotal = swimPaymentsAggregate._sum.amount ?? 0;

    // Online orders count only once their money is received (sale-money.ts).
    const { totalUnitsSold: swimGearUnitsSold, totalSalesRevenue: swimGearRevenue } =
      aggregateSalesStats(swimGearSales);

    // 2-4. These queries do not depend on each other, so they share one round trip
    //      (they used to run one after another). Only the activity name lookup needs
    //      the groupBy result, so it is chained inside its own branch.
    const [
      popularActivityName,
      activeSessions,
      returningClientsCount,
      recentRedemptions,
      lowBalanceClients,
    ] = await Promise.all([
      prisma.redemption
        .groupBy({
          by: ["activityId"],
          _count: { activityId: true },
          orderBy: {
            _count: { activityId: "desc" },
          },
          take: 1,
        })
        .then(async (popularActivities) => {
          if (popularActivities.length === 0) return "None";
          const act = await prisma.activity.findUnique({
            where: { id: popularActivities[0].activityId },
            select: { name: true },
          });
          return act ? `${act.name} (${popularActivities[0]._count.activityId})` : "None";
        }),
      prisma.activitySession.findMany({
        where: {
          active: true,
          capacity: { not: null, gt: 0 },
        },
        include: {
          _count: {
            select: { redemptions: true },
          },
        },
      }),
      prisma.invoice
        .groupBy({
          by: ["clientId"],
          where: { status: "paid" },
          _count: { clientId: true },
          having: {
            clientId: {
              _count: { gt: 1 },
            },
          },
        })
        .then((groups) => groups.length)
        .catch((err) => {
          console.error("[Dashboard] Failed to query returning clients count:", err);
          return 0;
        }),
      // Fetch Recent Redemptions & Low Balance Clients for existing list UI
      prisma.redemption.findMany({
        include: {
          client: { select: { fullName: true, id: true } },
          activity: { select: { name: true } },
          session: { select: { sessionDate: true } },
          checkIns: {
            select: { scannedAt: true, status: true },
            orderBy: { scannedAt: "desc" },
            take: 1,
          },
        },
        orderBy: { redeemedAt: "desc" },
        take: 8,
      }),
      prisma.client.findMany({
        take: 5,
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          fullName: true,
          email: true,
          phone: true,
          ledgerEntries: {
            select: { delta: true },
          },
          cards: {
            where: { status: "active" },
            take: 1,
            select: { cardCode: true },
          },
        },
      }),
    ]);

    let totalBookings = 0;
    let totalCapacity = 0;
    for (const session of activeSessions) {
      totalBookings += session._count.redemptions;
      totalCapacity += session.capacity ?? 0;
    }
    const attendanceRate = totalCapacity > 0 ? Math.round((totalBookings / totalCapacity) * 100) : 0;
    const utilizationRate = creditsSold > 0 ? Math.round((creditsUsed / creditsSold) * 100) : 0;
    const soldCreditRevenue = Math.round(creditsSold * creditRate);

    const lowBalance = lowBalanceClients
      .map((client) => ({
        ...client,
        balance: Number(client.ledgerEntries.reduce((sum, e) => sum + e.delta, 0).toFixed(2)),
      }))
      .filter((client) => client.balance <= 1 && client.balance >= 0)
      .slice(0, 5);

    const serializedLowBalance = lowBalance.map((client) => ({
      id: client.id,
      fullName: client.fullName,
      balance: client.balance,
      cards: client.cards.map((card) => ({
        cardCode: card.cardCode,
      })),
    }));

    const serializedRecentRedemptions = recentRedemptions.map((item) => ({
      id: item.id,
      creditsUsed: item.creditsUsed,
      redeemedAt: item.redeemedAt.toISOString(),
      sessionDate: item.session?.sessionDate ? item.session.sessionDate.toISOString() : null,
      checkInAt: item.checkIns?.[0]?.scannedAt ? item.checkIns[0].scannedAt.toISOString() : null,
      client: {
        id: item.client?.id ?? "",
        fullName: item.client?.fullName ?? "Client",
      },
      activity: {
        name: item.activity?.name ?? "Activity",
      },
    }));

    return (
      <DashboardClient
        clientCount={clientCount}
        activeCards={activeClientCardsCount}
        todayRedemptions={todayRedemptions}
        creditsRemaining={creditsRemaining}
        creditsSold={creditsSold}
        creditsUsed={creditsUsed}
        lowBalance={serializedLowBalance}
        recentRedemptions={serializedRecentRedemptions}
        revenueToday={revenueToday}
        revenueThisMonth={revenueThisMonth}
        revenueThisYear={revenueThisYear}
        popularActivityName={popularActivityName}
        attendanceRate={attendanceRate}
        utilizationRate={utilizationRate}
        inactiveCardsCount={inactiveCardsCount}
        newClientsThisMonth={newClientsThisMonth}
        returningClientsCount={returningClientsCount}
        soldCreditRevenue={soldCreditRevenue}
        creditRate={creditRate}
        swimMembersCount={swimMembersCount}
        swimPendingLeadsCount={swimPendingLeadsCount}
        swimActiveGroupsCount={swimActiveGroupsCount}
        swimRevenueTotal={swimRevenueTotal}
        storeProductsCount={storeProductsCount}
        swimGearArticlesCount={swimGearArticlesCount}
        swimGearUnitsSold={swimGearUnitsSold}
        swimGearRevenue={swimGearRevenue}
      />
    );
  } catch (error) {
    console.error("[AdminDashboardPage] Exception loading dashboard metrics:", error);
    return (
      <DashboardClient
        clientCount={0}
        activeCards={0}
        todayRedemptions={0}
        creditsRemaining={0}
        creditsSold={0}
        creditsUsed={0}
        lowBalance={[]}
        recentRedemptions={[]}
        revenueToday={0}
        revenueThisMonth={0}
        revenueThisYear={0}
        popularActivityName="None"
        attendanceRate={0}
        utilizationRate={0}
        inactiveCardsCount={0}
        newClientsThisMonth={0}
        returningClientsCount={0}
        soldCreditRevenue={0}
        creditRate={1900}
        swimMembersCount={0}
        swimPendingLeadsCount={0}
        swimActiveGroupsCount={0}
        swimRevenueTotal={0}
        storeProductsCount={0}
        swimGearArticlesCount={0}
        swimGearUnitsSold={0}
        swimGearRevenue={0}
      />
    );
  }
}
