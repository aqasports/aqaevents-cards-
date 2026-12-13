/**
 * What staff and customers type on a phone, read for the orders screen. Safe for browser code.
 * No emojis, Western Arabic numerals only.
 */

import { parseIntegerInput } from "@/lib/swim-equipment-utils";

/** Arabic and Persian digits as 0-9: phone keyboards type them. */
export const plainDigits = (text: string) =>
  text
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));

/** The call and WhatsApp links of a phone as typed. Null: that button cannot work. */
export function phoneLinks(phone: string): { tel: string | null; whatsapp: string | null } {
  const dialled = plainDigits(phone)
    .replace(/[^\d+]/g, "")
    .replace(/(?!^)\+/g, "");
  const local = dialled.replace(/^(\+|00)?2130?/, "0");
  const length = dialled.replace("+", "").length;
  return {
    // 15 digits is the longest phone number there is: more means two numbers in one box.
    tel: length >= 6 && length <= 15 ? `tel:${dialled}` : null,
    whatsapp: /^0[567]\d{8}$/.test(local) ? `https://wa.me/213${local.slice(1)}` : null,
  };
}

/** Whole dinars as typed, spaces allowed. Null: nothing usable was typed. */
export function parseDinars(text: string): number | null {
  const value = parseIntegerInput(plainDigits(text).replace(/\s/g, ""));
  return value !== null && value <= 2_147_483_647 ? value : null;
}

/** A date as a date input holds it, by the browser's own calendar. */
export function dayInput(now: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

/** Algeria is UTC+1 all year. Noon keeps the picked day in the same month wherever it is read. */
export const moneyAt = (day: string) => `${day}T12:00:00+01:00`;
