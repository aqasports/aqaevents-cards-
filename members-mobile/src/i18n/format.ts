import type { MemberGroupOption } from "../contract";

type Translate = (key: string, params?: Record<string, string | number>) => string;

/** "2026-11-18" or an ISO date-time -> "18/11/2026" (digits 0-9 in every language). */
export function formatDate(value: string): string {
  const [y, m, d] = value.slice(0, 10).split("-");
  return y && m && d ? `${d}/${m}/${y}` : value;
}

/** ISO date-time -> "HH:mm" in the phone's time zone. */
export function formatClock(iso: string): string {
  const date = new Date(iso);
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

/** "Saturday 18:00 (Azal), Wednesday 17:30 (Azal)" in the app language. */
export function formatGroupSlots(t: Translate, slots: MemberGroupOption["slots"]): string {
  return slots
    .map((slot) =>
      [slot.day ? t(`days.${slot.day}`) : "", slot.time, slot.location ? `(${slot.location})` : ""]
        .filter(Boolean)
        .join(" ")
    )
    .join(", ");
}
