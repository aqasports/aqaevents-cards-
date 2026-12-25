/** The page families are sent to, on the club's own address. */
export const MEMBERS_DOWNLOAD_PAGE_URL = "https://aqasports.com/swim/app";

/**
 * Where the Android app file is hosted, from the server settings. Null until an https address is set,
 * so no page or message ever offers a download that does not exist.
 */
export function membersDownload(): { url: string; version: string | null } | null {
  const url = process.env.MEMBERS_APK_URL?.trim() ?? "";
  if (!url.startsWith("https://")) return null;
  return { url, version: process.env.MEMBERS_APK_VERSION?.trim() || null };
}
