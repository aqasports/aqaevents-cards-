"use client";

import { Suspense } from "react";
import { CallsErrorBoundary } from "@/components/admin/swim/calls/CallsErrorBoundary";
import { SwimCallsDesk } from "@/components/admin/swim/calls/SwimCallsDesk";

export default function SwimCallsPage() {
  return (
    <Suspense fallback={null}>
      <CallsErrorBoundary>
        <SwimCallsDesk />
      </CallsErrorBoundary>
    </Suspense>
  );
}
