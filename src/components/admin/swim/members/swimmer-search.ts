type SearchedSwimmer = {
  fullName: string;
  swimId: string;
  phone?: string | null;
  groupNames?: string | null;
  group?: { name: string } | null;
  card?: { cardCode: string } | null;
};

/** Name, phone (with or without spaces), swimmer ID, card code or group. */
export function matchesSwimmer(member: SearchedSwimmer, term: string): boolean {
  const q = term.toLowerCase().trim();
  if (!q) return true;
  const digits = q.replace(/[\s.-]/g, "");
  return (
    [member.fullName, member.swimId, member.card?.cardCode, member.groupNames || member.group?.name].some((text) =>
      text?.toLowerCase().includes(q)
    ) ||
    (/^\+?\d+$/.test(digits) && (member.phone ?? "").replace(/[\s.-]/g, "").includes(digits))
  );
}
