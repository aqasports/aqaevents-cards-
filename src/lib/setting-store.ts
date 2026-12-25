import { prisma } from "@/lib/prisma";

/**
 * Several money records are one JSON value each, replaced as a whole. Writing only when the value is
 * still the one the screen loaded stops a second admin, or a screen that failed to load, from
 * overwriting it. Returns the new version, or null when the screen is out of date.
 */
export async function writeSettingIfUnchanged(
  key: string,
  value: string,
  baseVersion: string | null
): Promise<string | null> {
  const select = { updatedAt: true } as const;
  const current = await prisma.platformSetting.findUnique({ where: { key }, select });
  if ((current?.updatedAt.toISOString() ?? null) !== baseVersion) return null;

  if (current) {
    const { count } = await prisma.platformSetting.updateMany({
      where: { key, updatedAt: current.updatedAt },
      data: { value },
    });
    if (count === 0) return null;
  } else {
    await prisma.platformSetting.create({ data: { key, value } });
  }

  const saved = await prisma.platformSetting.findUnique({ where: { key }, select });
  return saved!.updatedAt.toISOString();
}

export const STALE_SETTING_ERROR = "These records changed since this page loaded. Reload the page and try again.";
