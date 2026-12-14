"use client";

import { useEffect, useState } from "react";

export const COURIER_NAMES: Record<string, string> = { zr: "ZR Express", yalidine: "Yalidine" };

export type Couriers = {
  couriers: Array<{ id: string; ready: boolean }>;
  main: string;
  zr_key_expires: string | null;
};

/** Read once when the screen opens. Null when the shop gives no answer: parcels are then typed by hand. */
export function useCouriers(): Couriers | null {
  const [couriers, setCouriers] = useState<Couriers | null>(null);
  useEffect(() => {
    fetch("/api/admin/store/couriers", { cache: "no-store" })
      .then(async (res) => (res.ok ? ((await res.json()) as Couriers) : null))
      .then((answer) => setCouriers(answer?.couriers ? answer : null))
      .catch(() => {});
  }, []);
  return couriers;
}

/** The end date of the ZR key when it is 30 days away or less, or past. */
export function zrKeyWarning(expires: string | null, now: Date): string | null {
  const end = expires ? Date.parse(expires) : NaN;
  return Number.isFinite(end) && end - now.getTime() <= 30 * 24 * 60 * 60 * 1000 ? expires : null;
}
