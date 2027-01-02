const DATE_LOCALES = { en: "en-GB", fr: "fr-FR", ar: "ar-DZ-u-nu-latn" };

/** "30 Dec 2026, 09:08", always with 0-9 digits. */
export function formatDate(value: string | null, locale: keyof typeof DATE_LOCALES = "en"): string {
  if (!value) return "-";
  return new Date(value).toLocaleString(DATE_LOCALES[locale], { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}
