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
