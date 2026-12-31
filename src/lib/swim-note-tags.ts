/**
 * Swimmer notes hold what staff typed and hidden tags the ERP writes for itself (groups, debt, plan,
 * website form...). Staff see and edit only the text; the tags are put back untouched.
 */
const TAG =
  /\[AQA_META_START\][\s\S]*?\[AQA_META_END\]|\[AQA_META:\{[\s\S]*?\}\]|\[(?:DETAILS_SUMMARY|GROUPS|DEBT|POOLPAID|PERKS|TERM|SIDE_POCKET|NEXT_MONTH_PAID|AQA_EVENT_CARD|PAY_REQ_SENT)(?::[^\]]*)?\]/g;

/** The notes without the tags. Line breaks stay. */
export function noteText(notes: string | null | undefined): string {
  return (notes ?? "")
    .replace(TAG, "\0")
    .split("\n")
    .map((line) =>
      line.includes("\0")
        ? // A tag leaves its " | " separator behind.
          line
            .replaceAll("\0", "")
            .replace(/\|\s*(?=\|)/g, "")
            .replace(/^\s*\|\s*|\s*\|\s*$/g, "")
            .trim()
        : line
    )
    .filter((line, i, lines) => line !== "" || (i > 0 && lines[i - 1] !== ""))
    .join("\n")
    .trim();
}

/** What the swimmer filled in on the website, in words. */
export function noteFormSummary(notes: string | null | undefined): string {
  return (notes ?? "").match(/\[DETAILS_SUMMARY:([^\]]*)\]/)?.[1].trim() ?? "";
}

/** The notes to save after staff edited the text. `dropDebt` removes the old debt tag. */
export function withNoteText(stored: string | null | undefined, text: string, dropDebt = false): string {
  const notes = stored ?? "";
  const edited = text.trim();
  if (!dropDebt && edited === noteText(notes)) return notes;
  const tags = (notes.match(TAG) ?? []).filter((tag) => !(dropDebt && tag.startsWith("[DEBT")));
  return [edited, ...tags].filter(Boolean).join(" | ");
}
