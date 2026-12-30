/** "30 Dec 2026, 09:08", always with 0-9 digits. */
export function formatDate(value: string | null): string {
  if (!value) return "-";
  return new Date(value).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}
