import { prisma } from "@/lib/prisma";
import { countSecondaryByGroup, decodeMemberGroupIds } from "@/lib/swim-groups";

/**
 * Adds `groupIds` and `groupNames` ("A + B") to swimmers read from the database, whose `group`
 * relation only holds the first one. The group list is read only when a swimmer has a second group.
 */
export async function withGroupNames<
  M extends { groupId: string | null; notes: string | null; group?: { name: string } | null },
>(members: M[]): Promise<Array<M & { groupIds: string[]; groupNames: string | null }>> {
  const needsList = members.some((m) => m.groupId && m.notes?.includes("[GROUPS:"));
  const groups = needsList ? await prisma.swimGroup.findMany({ select: { id: true, name: true } }) : [];
  const names = new Map(groups.map((g) => [g.id, g.name]));

  return members.map((m) => {
    const groupIds = decodeMemberGroupIds(m.notes, m.groupId);
    const groupNames = groupIds
      .map((id) => (id === m.groupId ? m.group?.name ?? names.get(id) : names.get(id)))
      .filter(Boolean)
      .join(" + ");
    return { ...m, groupIds, groupNames: groupNames || null };
  });
}

/** The database count of a group holds its first-group swimmers only: add the second and third ones. */
export async function addSecondaryCounts<G extends { id: string; _count: { swimmers: number } }>(groups: G[]): Promise<G[]> {
  if (groups.length === 0) return groups;
  const extra = countSecondaryByGroup(
    await prisma.swimMember.findMany({
      where: { groupId: { not: null }, notes: { contains: "[GROUPS:" } },
      select: { groupId: true, notes: true },
    })
  );
  return groups.map((g) => ({ ...g, _count: { ...g._count, swimmers: g._count.swimmers + (extra[g.id] ?? 0) } }));
}
