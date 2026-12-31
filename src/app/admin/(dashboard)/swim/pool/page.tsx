"use client";

import { Suspense } from "react";
import { SwimPoolDesk } from "@/components/admin/swim/pool/SwimPoolDesk";

export default function SwimPoolPage() {
  return (
    <Suspense fallback={null}>
      <SwimPoolDesk />
    </Suspense>
  );
}
