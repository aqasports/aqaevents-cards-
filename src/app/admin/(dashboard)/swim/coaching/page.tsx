"use client";

import { Suspense } from "react";
import { SwimCoachingDesk } from "@/components/admin/swim/coaching/SwimCoachingDesk";

export default function SwimCoachingPage() {
  return (
    <Suspense fallback={null}>
      <SwimCoachingDesk />
    </Suspense>
  );
}
