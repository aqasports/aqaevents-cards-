import { Suspense } from "react";
import { SwimBar } from "@/components/admin/menu/SwimBar";

export default function SwimLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="space-y-5">
      <Suspense fallback={null}>
        <SwimBar />
      </Suspense>
      {children}
    </div>
  );
}
