import { describe, it, expect } from "vitest";
import {
  computePeriodFinancialReport,
  compareFinancialPeriods,
  runWhatIfSimulation,
  computeFinancialHealthScore,
  generateFinancialInsights,
  buildMonthlyFinancialSeries,
  resolveFormulaMonths,
  extractRealActiveMonthKeys,
  FINANCIAL_KNOWLEDGE_PILLS,
  DEFAULT_FINANCE_LEDGER_STATE,
  DEFAULT_FINANCE_GOALS,
  FinanceMemberInput,
  SwimFinanceLedgerState,
} from "./swim-finance";
import { SwimGroupReference } from "./swim-pool-dispatch";

const mockGroups: SwimGroupReference[] = [
  {
    id: "grp_1",
    name: "Lun 18:00 Karim B Azal",
    category: "homme",
    level: "G10",
    coachName: "Karim Benali",
    schedule: "Lundi 18:00 \u00b7 Azal",
    capacity: 10,
    active: true,
  },
  {
    id: "grp_2",
    name: "Mar 10:00 Sarah M Azal",
    category: "femme",
    level: "MAX5",
    coachName: "Sarah Mansouri",
    schedule: "Mardi 10:00 \u00b7 Azal",
    capacity: 5,
    active: true,
  },
];

const mockMembers: FinanceMemberInput[] = [
  // 1. Assigned & fully paid & poolpaid
  {
    id: "m_1",
    swimId: "SWM-001001",
    fullName: "Amine Khelifi",
    phone: "0550000001",
    category: "homme",
    level: "new_aqa",
    formula: "G10",
    duration: "3m",
    priceDA: 21900,
    paymentStatus: "paid",
    notes: "[POOLPAID:Octobre]",
    groupId: "grp_1",
    group: mockGroups[0],
    dateOfStart: "2026-10-05",
    payments: [{ amount: 21900, paidAt: "2026-10-05T10:00:00.000Z" }],
  },
  // 2. Assigned & partial payment (still to pay = 11900) & poolpaid
  {
    id: "m_2",
    swimId: "SWM-001002",
    fullName: "Yacine Brahimi",
    phone: "0550000002",
    category: "homme",
    level: "old_aqa",
    formula: "G10",
    duration: "3m",
    priceDA: 21900,
    paymentStatus: "partial",
    notes: "[POOLPAID:Octobre]",
    groupId: "grp_1",
    group: mockGroups[0],
    dateOfStart: "2026-10-10",
    payments: [{ amount: 10000, paidAt: "2026-10-10T12:00:00.000Z" }],
  },
  // 3. Assigned & unpaid (still to pay = 28500) & NOT poolpaid yet
  {
    id: "m_3",
    swimId: "SWM-001003",
    fullName: "Nadia Touati",
    phone: "0550000003",
    category: "femme",
    level: "new_aqa",
    formula: "MAX5",
    duration: "3m",
    priceDA: 28500,
    paymentStatus: "unpaid",
    notes: null,
    groupId: "grp_2",
    group: mockGroups[1],
    dateOfStart: "2026-10-12",
    payments: [],
  },
  // 4. Unassigned client (no debt) -> should NOT be counted in assigned clients revenue
  {
    id: "m_4",
    swimId: "SWM-001004",
    fullName: "Unassigned Prospect",
    phone: "0550000004",
    category: "homme",
    level: "new_aqa",
    formula: "G10",
    duration: "3m",
    priceDA: 21900,
    paymentStatus: "unpaid",
    notes: null,
    groupId: null,
    group: null,
    dateOfStart: "2026-10-15",
    payments: [],
  },
];

describe("AQA Swim Financial & Accounting Engine", () => {
  it("counts all assigned clients (paid + still to pay) and subtracts poolpaid, coach salaries, and other expenses", () => {
    const customLedger: SwimFinanceLedgerState = {
      ...DEFAULT_FINANCE_LEDGER_STATE,
      includeEquipmentMargin: false,
      coachSalaries: {
        "karim benali": {
          coachId: "c_karim",
          coachName: "Karim Benali",
          mode: "fixed_monthly",
          fixedMonthlyDA: 15000,
          perGroupDA: 0,
          perSessionDA: 0,
          revenueSharePct: 0,
          bonusDA: 2000,
          deductionDA: 0,
          isPaid: true,
        },
        "sarah mansouri": {
          coachId: "c_sarah",
          coachName: "Sarah Mansouri",
          mode: "per_group",
          fixedMonthlyDA: 0,
          perGroupDA: 10000,
          perSessionDA: 0,
          revenueSharePct: 0,
          bonusDA: 0,
          deductionDA: 0,
          isPaid: false,
        },
      },
      customExpenses: [
        {
          id: "exp_1",
          label: "Campagne Ads Octobre",
          category: "marketing",
          amountDA: 5000,
          date: "2026-10-08",
          monthKey: "2026-10",
          recurring: false,
          status: "paid",
        },
      ],
    };

    const report = computePeriodFinancialReport({
      members: mockMembers,
      groups: mockGroups,
      ledger: customLedger,
      filter: {
        mode: "month",
        monthKey: "2026-10",
      },
      accountingBasis: "accrual",
      poolBasis: "poolpaid_only",
      recognitionMode: "full_contract",
      includeEquipmentMargin: false,
    });

    // 3 assigned members (m_4 is unassigned and ignored)
    expect(report.assignedClientsCount).toBe(3);
    expect(report.fullyPaidClientsCount).toBe(1);
    expect(report.partialClientsCount).toBe(1);
    expect(report.unpaidClientsCount).toBe(1);

    // Revenue: 21900 + 21900 + 28500 = 72300 DA
    // Paid: 21900 + 10000 + 0 = 31900 DA
    // Still to pay: 0 + 11900 + 28500 = 40400 DA
    expect(report.revenuePaidDA).toBe(31900);
    expect(report.revenueStillToPayDA).toBe(40400);
    expect(report.grossClientRevenueDA).toBe(72300);

    // PoolPaid: m_1 and m_2 are in Soir 1x (18:00 -> 4000 DA each) => 8000 DA confirmed poolpaid
    // m_3 is in Matin 1x (10:00 -> 3500 DA) not poolpaid yet => projected all assigned = 11500 DA
    expect(report.poolPaidClientsCount).toBe(2);
    expect(report.poolPaidConfirmedDA).toBe(8000);
    expect(report.poolProjectedAllAssignedDA).toBe(11500);
    expect(report.appliedPoolExpenseDA).toBe(8000);

    // Coach salaries: Karim = 15000 + 2000 = 17000 DA; Sarah = 10000 * 1 group = 10000 DA => 27000 DA
    expect(report.coachSalaryTotalDA).toBe(27000);
    expect(report.coachSalaryPaidDA).toBe(17000);
    expect(report.coachSalaryPendingDA).toBe(10000);

    // Other expenses: 5000 DA
    expect(report.otherExpensesTotalDA).toBe(5000);

    // Total expenses: 8000 + 27000 + 5000 = 40000 DA
    expect(report.totalExpensesDA).toBe(40000);

    // Net Profit (Accrual = Paid + Still to pay - Expenses): 72300 - 40000 = 32300 DA
    expect(report.netProfitAccrualDA).toBe(32300);
    expect(report.activeNetProfitDA).toBe(32300);

    // Net Profit (Cash = Paid only - Expenses): 31900 - 40000 = -8100 DA
    expect(report.netProfitCashDA).toBe(-8100);
  });

  it("compares two periods and computes accurate deltas and what-if simulation", () => {
    const reportOct = computePeriodFinancialReport({
      members: mockMembers,
      groups: mockGroups,
      ledger: DEFAULT_FINANCE_LEDGER_STATE,
      filter: { mode: "month", monthKey: "2026-10" },
      recognitionMode: "full_contract",
    });

    const reportSep = computePeriodFinancialReport({
      members: [],
      groups: mockGroups,
      ledger: DEFAULT_FINANCE_LEDGER_STATE,
      filter: { mode: "month", monthKey: "2026-09" },
      recognitionMode: "full_contract",
    });

    const cmp = compareFinancialPeriods(reportOct, reportSep);
    expect(cmp.deltas.assignedClientsDelta).toBe(3);
    expect(cmp.deltas.revenueDeltaDA).toBe(72300);

    const sim = runWhatIfSimulation(reportOct, {
      extraSwimmers: 10,
      priceChangePct: 0,
      poolCostChangePct: 0,
      coachSalaryChangePct: 0,
      targetCollectionRatePct: 90,
    });
    expect(sim.projectedSwimmers).toBe(13);
    expect(sim.projectedRevenueDA).toBeGreaterThan(reportOct.totalRecognizedRevenueDA);
  });

  it("accurately amortizes Silver, Gold, and Diamond across contract months (Oct 7300, Nov 7300, Dec 7300)", () => {
    // Exact user test case:
    // Silver: 21900 DA / 3 = 7300 DA / month for Oct, Nov, Dec.
    // Must NOT pump all money into October leaving November and December with zero.
    const silverSwimmer: FinanceMemberInput = {
      id: "silver_1",
      swimId: "SWM-SILVER",
      fullName: "Farid Belhadj",
      phone: "0550111111",
      category: "homme",
      level: "new_aqa",
      formula: "Silver",
      duration: "3m",
      priceDA: 21900,
      paymentStatus: "paid",
      notes: "[POOLPAID:Octobre]",
      groupId: "grp_1",
      group: mockGroups[0],
      dateOfStart: "2026-10-01",
      payments: [{ amount: 21900, paidAt: "2026-10-01T10:00:00.000Z" }],
    };

    // Gold: 39900 DA / 6 = 6650 DA / month for 6 months
    const goldSwimmer: FinanceMemberInput = {
      id: "gold_1",
      swimId: "SWM-GOLD",
      fullName: "Sofiane Feghouli",
      phone: "0550222222",
      category: "homme",
      level: "old_aqa",
      formula: "Gold",
      duration: "6m",
      priceDA: 39900,
      paymentStatus: "paid",
      notes: "[POOLPAID:Octobre]",
      groupId: "grp_1",
      group: mockGroups[0],
      dateOfStart: "2026-10-01",
      payments: [{ amount: 39900, paidAt: "2026-10-01T10:00:00.000Z" }],
    };

    // Diamond: 54900 DA / 9 = 6100 DA / month for 9 months
    const diamondSwimmer: FinanceMemberInput = {
      id: "diamond_1",
      swimId: "SWM-DIAMOND",
      fullName: "Riyad Mahrez",
      phone: "0550333333",
      category: "homme",
      level: "new_aqa",
      formula: "Diamond",
      duration: "9m",
      priceDA: 54900,
      paymentStatus: "paid",
      notes: "[POOLPAID:Octobre]",
      groupId: "grp_1",
      group: mockGroups[0],
      dateOfStart: "2026-10-01",
      payments: [{ amount: 54900, paidAt: "2026-10-01T10:00:00.000Z" }],
    };

    // 1. Verify formula months resolver
    expect(resolveFormulaMonths("3m", "Silver")).toBe(3);
    expect(resolveFormulaMonths("6m", "Gold")).toBe(6);
    expect(resolveFormulaMonths("9m", "Diamond")).toBe(9);
    expect(resolveFormulaMonths("1m", "Starter")).toBe(1);
    expect(resolveFormulaMonths(null, "Recommande")).toBe(6);
    expect(resolveFormulaMonths(null, "Economique")).toBe(9);

    // 2. Test Silver month by month: October, November, December
    const testMembers = [silverSwimmer];

    const reportOct = computePeriodFinancialReport({
      members: testMembers,
      groups: mockGroups,
      ledger: DEFAULT_FINANCE_LEDGER_STATE,
      filter: { mode: "month", monthKey: "2026-10" },
      recognitionMode: "monthly_amortized",
    });

    const reportNov = computePeriodFinancialReport({
      members: testMembers,
      groups: mockGroups,
      ledger: DEFAULT_FINANCE_LEDGER_STATE,
      filter: { mode: "month", monthKey: "2026-11" },
      recognitionMode: "monthly_amortized",
    });

    const reportDec = computePeriodFinancialReport({
      members: testMembers,
      groups: mockGroups,
      ledger: DEFAULT_FINANCE_LEDGER_STATE,
      filter: { mode: "month", monthKey: "2026-12" },
      recognitionMode: "monthly_amortized",
    });

    const reportJan = computePeriodFinancialReport({
      members: testMembers,
      groups: mockGroups,
      ledger: DEFAULT_FINANCE_LEDGER_STATE,
      filter: { mode: "month", monthKey: "2027-01" },
      recognitionMode: "monthly_amortized",
    });

    // October: exactly 7300 DA (21900 / 3)
    expect(reportOct.assignedClientsCount).toBe(1);
    expect(reportOct.totalRecognizedRevenueDA).toBe(7300);
    expect(reportOct.revenuePaidDA).toBe(7300);
    expect(reportOct.revenueStillToPayDA).toBe(0);
    expect(reportOct.swimmerRows[0].monthlyRateDA).toBe(7300);
    expect(reportOct.swimmerRows[0].contractMonths).toBe(3);

    // November: exactly 7300 DA (not zero!)
    expect(reportNov.assignedClientsCount).toBe(1);
    expect(reportNov.totalRecognizedRevenueDA).toBe(7300);
    expect(reportNov.revenuePaidDA).toBe(7300);
    expect(reportNov.revenueStillToPayDA).toBe(0);

    // December: exactly 7300 DA (not zero!)
    expect(reportDec.assignedClientsCount).toBe(1);
    expect(reportDec.totalRecognizedRevenueDA).toBe(7300);
    expect(reportDec.revenuePaidDA).toBe(7300);
    expect(reportDec.revenueStillToPayDA).toBe(0);

    // Total across 3 months equals full contract
    expect(
      reportOct.totalRecognizedRevenueDA +
        reportNov.totalRecognizedRevenueDA +
        reportDec.totalRecognizedRevenueDA
    ).toBe(21900);

    // January: 0 DA because 3-month contract ended in December
    expect(reportJan.assignedClientsCount).toBe(0);
    expect(reportJan.totalRecognizedRevenueDA).toBe(0);

    // 3. Test Gold (39900 DA / 6 = 6650 DA/month)
    const goldReportOct = computePeriodFinancialReport({
      members: [goldSwimmer],
      groups: mockGroups,
      ledger: DEFAULT_FINANCE_LEDGER_STATE,
      filter: { mode: "month", monthKey: "2026-10" },
      recognitionMode: "monthly_amortized",
    });
    expect(goldReportOct.totalRecognizedRevenueDA).toBe(6650);
    expect(goldReportOct.swimmerRows[0].monthlyRateDA).toBe(6650);
    expect(goldReportOct.swimmerRows[0].contractMonths).toBe(6);

    // 4. Test Diamond (54900 DA / 9 = 6100 DA/month)
    const diamondReportOct = computePeriodFinancialReport({
      members: [diamondSwimmer],
      groups: mockGroups,
      ledger: DEFAULT_FINANCE_LEDGER_STATE,
      filter: { mode: "month", monthKey: "2026-10" },
      recognitionMode: "monthly_amortized",
    });
    expect(diamondReportOct.totalRecognizedRevenueDA).toBe(6100);
    expect(diamondReportOct.swimmerRows[0].monthlyRateDA).toBe(6100);
    expect(diamondReportOct.swimmerRows[0].contractMonths).toBe(9);

    // 5. Test multi-month time series trend
    const series = buildMonthlyFinancialSeries({
      monthKeys: ["2026-10", "2026-11", "2026-12", "2027-01"],
      members: [silverSwimmer],
      groups: mockGroups,
      ledger: DEFAULT_FINANCE_LEDGER_STATE,
      recognitionMode: "monthly_amortized",
    });

    expect(series[0].totalRevenueDA).toBe(7300); // Oct
    expect(series[1].totalRevenueDA).toBe(7300); // Nov
    expect(series[2].totalRevenueDA).toBe(7300); // Dec
    expect(series[3].totalRevenueDA).toBe(0);    // Jan
  });

  it("computes financial health score, diagnostics and accounting knowledge pills", () => {
    const report = computePeriodFinancialReport({
      members: mockMembers,
      groups: mockGroups,
      ledger: DEFAULT_FINANCE_LEDGER_STATE,
      filter: { mode: "month", monthKey: "2026-10" },
    });

    const health = computeFinancialHealthScore(report);
    expect(health.score).toBeGreaterThanOrEqual(0);
    expect(health.score).toBeLessThanOrEqual(100);
    expect(["A", "B", "C", "D"]).toContain(health.grade);

    const insights = generateFinancialInsights(report);
    expect(insights.length).toBeGreaterThan(0);
    expect(insights[0].actionableRecommendation).toBeDefined();

    expect(FINANCIAL_KNOWLEDGE_PILLS.length).toBeGreaterThanOrEqual(4);
    expect(FINANCIAL_KNOWLEDGE_PILLS[0].keyFormula).toBeDefined();
  });

  it("strictly excludes future months when extracting real active month keys unless projections are enabled", () => {
    // Member starts Oct 2026 with 3-month formula (Oct, Nov, Dec 2026)
    const activeMember: FinanceMemberInput = {
      id: "m_oct",
      swimId: "SWM-999001",
      fullName: "Test Octubre",
      phone: "0555000000",
      category: "homme",
      level: "new_aqa",
      formula: "G10",
      duration: "3m",
      priceDA: 21900,
      paymentStatus: "paid",
      notes: null,
      groupId: "grp_1",
      group: mockGroups[0],
      dateOfStart: "2026-10-01",
      createdAt: "2026-10-01T10:00:00.000Z",
      payments: [{ amount: 21900, paidAt: "2026-10-01T10:00:00.000Z" }],
    };

    const fixedCurrentDate = new Date("2026-10-26T12:00:00.000Z");

    // 1. Without future projections: only real past & current months up to 2026-10
    const realMonthsOnly = extractRealActiveMonthKeys({
      members: [activeMember],
      ledger: DEFAULT_FINANCE_LEDGER_STATE,
      currentDate: fixedCurrentDate,
      includeFutureProjections: false,
    });

    expect(realMonthsOnly).toContain("2026-10");
    expect(realMonthsOnly).not.toContain("2026-11");
    expect(realMonthsOnly).not.toContain("2026-12");
    expect(realMonthsOnly).not.toContain("2027-01");
    for (const m of realMonthsOnly) {
      expect(m <= "2026-10").toBe(true);
    }

    // 2. With future projections: includes active contract future months
    const projectedMonths = extractRealActiveMonthKeys({
      members: [activeMember],
      ledger: DEFAULT_FINANCE_LEDGER_STATE,
      currentDate: fixedCurrentDate,
      includeFutureProjections: true,
    });

    expect(projectedMonths).toContain("2026-10");
    expect(projectedMonths).toContain("2026-11");
    expect(projectedMonths).toContain("2026-12");

    // 3. Verify zeroed default financial targets (no hardcoded placeholder goals)
    expect(DEFAULT_FINANCE_GOALS.revenueTargetDA).toBe(0);
    expect(DEFAULT_FINANCE_GOALS.netProfitTargetDA).toBe(0);
    expect(DEFAULT_FINANCE_GOALS.assignedClientsTarget).toBe(0);
    expect(DEFAULT_FINANCE_GOALS.collectionRateTargetPct).toBe(0);
    expect(DEFAULT_FINANCE_GOALS.maxExpenseRatioPct).toBe(0);
  });

  it("never invents a coach salary: no configured pay means 0, configured pay is used as typed", () => {
    const testGroups: SwimGroupReference[] = [
      {
        id: "g_a1",
        name: "Lun 18:00 Coach A Azal",
        category: "homme",
        level: "G10",
        coachName: "Coach A",
        schedule: "Lundi 18:00 · Azal",
        capacity: 10,
        active: true,
      },
      {
        id: "g_a2",
        name: "Jeu 19:00 Coach A Indiv Azal",
        category: "homme",
        level: "indiv",
        coachName: "Coach A",
        schedule: "Jeudi 19:00 · Azal",
        capacity: 1,
        active: true,
      },
    ];

    const unconfigured = computePeriodFinancialReport({
      members: [],
      groups: testGroups,
      ledger: DEFAULT_FINANCE_LEDGER_STATE,
      filter: { mode: "month", monthKey: "2026-10" },
    });
    const rowA = unconfigured.coachRows.find((c) => c.coachKey === "coach a");
    expect(rowA).toBeDefined();
    expect(rowA!.totalSalaryDA).toBe(0);
    expect(unconfigured.coachSalaryTotalDA).toBe(0);

    const configured = computePeriodFinancialReport({
      members: [],
      groups: testGroups,
      ledger: {
        ...DEFAULT_FINANCE_LEDGER_STATE,
        coachSalaries: {
          "coach a": {
            coachId: rowA!.coachId,
            coachName: "Coach A",
            mode: "per_group",
            fixedMonthlyDA: 0,
            perGroupDA: 7000,
            perSessionDA: 0,
            revenueSharePct: 0,
            bonusDA: 1000,
            deductionDA: 500,
            isPaid: true,
          },
        },
      },
      filter: { mode: "month", monthKey: "2026-10" },
    });
    const cfgRow = configured.coachRows.find((c) => c.coachKey === "coach a")!;
    expect(cfgRow.baseSalaryDA).toBe(14000); // 7000 x 2 groups
    expect(cfgRow.totalSalaryDA).toBe(14500); // + 1000 bonus - 500 deduction
    expect(cfgRow.isPaid).toBe(true);
  });

  it("does not match the 6-month tier on unrelated words containing 'or'", () => {
    expect(resolveFormulaMonths(null, "Formule or")).toBe(6);
    expect(resolveFormulaMonths(null, "Mensuel formation")).toBe(1);
  });

  it("break-even is 0 instead of a made-up number when there is no revenue", () => {
    const report = computePeriodFinancialReport({
      members: [],
      groups: [],
      ledger: DEFAULT_FINANCE_LEDGER_STATE,
      filter: { mode: "month", monthKey: "2026-10" },
    });
    expect(report.breakEven.avgRevenuePerSwimmerDA).toBe(0);
    expect(report.breakEven.breakEvenSwimmersCount).toBe(0);
  });
});

describe("equipment sales in the period report", () => {
  const pool = [
    { id: "s1", article: "cap", sellPrice: 1000, costPrice: 600, quantity: 2, soldAt: "2026-10-10T10:00:00.000Z" },
    { id: "s2", article: "cap", sellPrice: 1000, costPrice: 600, quantity: 0, soldAt: "2026-11-10T10:00:00.000Z" },
  ];
  const report = (monthKey: string, equipmentSales = pool) =>
    computePeriodFinancialReport({
      members: [],
      groups: [],
      ledger: DEFAULT_FINANCE_LEDGER_STATE,
      filter: { mode: "month", monthKey },
      equipmentSales,
    });

  it("counts pool sales on the sale date", () => {
    expect(report("2026-10")).toMatchObject({ equipmentRevenueDA: 2000, equipmentCostDA: 1200 });
    expect(report("2026-11")).toMatchObject({ equipmentRevenueDA: 1000, equipmentCostDA: 600 });
    expect(extractRealActiveMonthKeys({ equipmentSales: pool, currentDate: new Date("2026-12-15T00:00:00Z") })).toEqual([
      "2026-10",
      "2026-11",
      "2026-12",
    ]);
  });
});

describe("equipment sales in the period report: online order rows", () => {
  const online = (meta: Record<string, unknown>) => ({
    id: "o",
    article: "cap",
    sellPrice: 2500,
    costPrice: 1500,
    quantity: 2,
    soldAt: "2026-12-01T10:00:00.000Z",
    notes: `[SALE_META_START]${JSON.stringify({ bundleId: "store:o1", ...meta })}[SALE_META_END]`,
  });
  const paid = online({ receivedDA: 4700, receivedAt: "2027-01-03T09:00:00Z" });
  const unpaid = online({ saleStatus: "reserved" });
  const report = (monthKey: string) =>
    computePeriodFinancialReport({
      members: [],
      groups: [],
      ledger: DEFAULT_FINANCE_LEDGER_STATE,
      filter: { mode: "month", monthKey },
      equipmentSales: [paid, unpaid],
    });

  it("counts only received money, in the month it arrived", () => {
    expect(report("2027-01")).toMatchObject({ equipmentRevenueDA: 4700, equipmentCostDA: 3000 });
    expect(report("2026-12")).toMatchObject({ equipmentRevenueDA: 0, equipmentCostDA: 0 });
    expect(
      extractRealActiveMonthKeys({ equipmentSales: [paid, unpaid], currentDate: new Date("2027-02-15T00:00:00Z") })
    ).toEqual(["2027-01", "2027-02"]);
  });
});
