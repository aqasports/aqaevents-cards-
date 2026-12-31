"use client";

import { Suspense } from "react";
import { SwimFinanceDesk } from "@/components/admin/swim/finance/SwimFinanceDesk";

export default function SwimFinancePage() {
  return (
    <Suspense fallback={null}>
      <SwimFinanceDesk />
    </Suspense>
  );
}
