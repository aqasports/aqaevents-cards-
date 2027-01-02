// The one list of the AQA Swim screens. The menu, the bar on top of the Swim pages, the Academy hub
// and the Ctrl K search are all drawn from it. Labels: menu-labels.ts.

export type SwimCounts = { swim: number; swimFormations: number; appRequests: number };

/** `path`: the screen has its own page. The others are tabs of /admin/swim. The key is the ?tab= value. */
const SECTIONS = [
  { key: "swimmers", screens: [{ key: "confirmed", path: "/admin/swim" }, { key: "calls", path: "/admin/swim/calls" }, { key: "cards", path: "/admin/swim/cards" }] },
  { key: "requests", screens: [{ key: "appRequests" }, { key: "leads", path: "/admin/swim/leads" }, { key: "formations" }] },
  { key: "groups", screens: [{ key: "groups", path: "/admin/swim/groups" }, { key: "calendar" }, { key: "coaching", path: "/admin/swim/coaching" }] },
  { key: "money", screens: [{ key: "payments" }, { key: "finance", path: "/admin/swim/finance" }, { key: "pool", path: "/admin/swim/pool" }] },
  { key: "app", screens: [{ key: "appCoaches", path: "/admin/swim/coach-app" }, { key: "appMembers", path: "/admin/swim/member-app" }, { key: "appNews" }, { key: "appChat" }, { key: "appSettings", path: "/admin/swim/app-settings" }] },
  { key: "apneaKids", screens: [{ key: "apnea" }, { key: "kids" }] },
  { key: "more", screens: [{ key: "equipment" }, { key: "backups" }, { key: "sectors" }] },
] as const;

export type SwimSectionKey = (typeof SECTIONS)[number]["key"];
export type SwimScreenKey = (typeof SECTIONS)[number]["screens"][number]["key"];
export type SwimScreen = { key: SwimScreenKey; href: string };

export const SWIM_SECTIONS: { key: SwimSectionKey; screens: SwimScreen[] }[] = SECTIONS.map((section) => ({
  key: section.key,
  screens: section.screens.map((screen) => ({
    key: screen.key,
    href: "path" in screen ? screen.path : `/admin/swim?tab=${screen.key}`,
  })),
}));

const ALL_SCREENS = SWIM_SECTIONS.flatMap((section) => section.screens);

/** The open screen for an address, old ones included. null outside AQA Swim. */
export function swimScreenAt(pathname: string, tab: string | null | undefined): SwimScreen | null {
  if (pathname !== "/admin/swim" && !pathname.startsWith("/admin/swim/")) return null;
  if (pathname === "/admin/swim") return ALL_SCREENS.find((screen) => screen.key === tab) ?? ALL_SCREENS[0];
  const page = pathname.split("/")[3];
  return ALL_SCREENS.find((screen) => screen.href === `/admin/swim/${page}`) ?? ALL_SCREENS[0];
}

export function swimSectionOf(screen: SwimScreen | null) {
  return SWIM_SECTIONS.find((section) => section.screens.some((item) => item.key === screen?.key)) ?? null;
}

/** What waits for an answer on a screen. */
export function swimScreenCount(key: SwimScreenKey, counts: SwimCounts): number {
  if (key === "appRequests") return counts.appRequests;
  if (key === "formations") return counts.swimFormations;
  if (key === "leads") return Math.max(0, counts.swim - counts.swimFormations);
  return 0;
}
