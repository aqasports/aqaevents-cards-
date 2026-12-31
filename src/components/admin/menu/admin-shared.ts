"use client";

import { createSharedState } from "@/lib/shared-state";

/** The answer of /api/admin/nav-counts. Only the menu asks for it; the Swim bar reads the same answer. */
export type NavCounts = {
  invoices: number;
  demands: number;
  proposals: number;
  checkIns: number;
  /** Every pending registration, formations included. */
  swim: number;
  swimFormations: number;
  appRequests: number;
  store: number;
};

export const navCounts = createSharedState<NavCounts>({
  invoices: 0,
  demands: 0,
  proposals: 0,
  checkIns: 0,
  swim: 0,
  swimFormations: 0,
  appRequests: 0,
  store: 0,
});

/** What is typed in the swimmer search. Never in the address: these are names and phone numbers. */
export const swimmerSearch = createSharedState("");
