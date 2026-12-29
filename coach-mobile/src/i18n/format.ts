/**
 * Message times in the phone's time zone, digits 0-9 in every language:
 * "14:05" for today, "18/11 14:05" this year, "18/11/2025 14:05" before.
 */
export function formatChatStamp(iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  const clock = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (sameDay) return clock;
  const day = `${pad(date.getDate())}/${pad(date.getMonth() + 1)}`;
  return date.getFullYear() === now.getFullYear()
    ? `${day} ${clock}`
    : `${day}/${date.getFullYear()} ${clock}`;
}

const DAYS = {
  fr: ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"],
  en: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"],
  ar: ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"],
} as const;

/** "2026-12-28" to "lun. 28/12", or "Lundi 28/12" when long. Digits stay 0-9 in every language. */
/** The phone's own calendar day: the saved workspace may date from yesterday, and the server counts in UTC. */
export function localToday(now: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** The server sends 100% for a swimmer with no recorded session: show that nothing is known instead. */
export function formatRate(m: { attendanceRate: number; totalPresences: number; totalAbsences: number }): string {
  return m.totalPresences + m.totalAbsences > 0 ? `${m.attendanceRate}%` : "-";
}

export function formatDay(iso: string, locale: "fr" | "en" | "ar", style: "short" | "long" = "short"): string {
  const day = iso.slice(0, 10);
  const date = new Date(`${day}T12:00:00Z`);
  if (Number.isNaN(date.getTime())) return iso;
  const name = DAYS[locale][date.getUTCDay()];
  const label =
    locale === "ar" ? name : style === "long" ? name[0].toUpperCase() + name.slice(1) : `${name.slice(0, 3)}${locale === "fr" ? "." : ""}`;
  return `${label} ${day.slice(8, 10)}/${day.slice(5, 7)}`;
}

/** "17:30 - 18:30", kept in that order inside Arabic text (which would otherwise show the end time first). */
export function formatTimeRange(start: string, end: string): string {
  return `\u2066${start} - ${end}\u2069`;
}

const CATEGORIES: Record<string, { fr: string; en: string; ar: string }> = {
  HOMME: { fr: "Hommes", en: "Men", ar: "رجال" },
  FEMME: { fr: "Femmes", en: "Women", ar: "نساء" },
  ENFANTS: { fr: "Enfants", en: "Kids", ar: "أطفال" },
};

/** The ERP's group category in the coach's language; an unknown one is shown as recorded. */
export function formatCategory(category: string, locale: "fr" | "en" | "ar"): string {
  const key = category.trim().toUpperCase();
  return CATEGORIES[key]?.[locale] ?? key;
}
