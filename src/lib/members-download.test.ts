import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { membersDownload, MEMBERS_DOWNLOAD_PAGE_URL } from "./members-download";
import { buildMemberInviteMessage } from "./member-auth";

afterEach(() => vi.unstubAllEnvs());

describe("members app download", () => {
  it("is unavailable until an https file address is set", () => {
    vi.stubEnv("MEMBERS_APK_URL", "");
    expect(membersDownload()).toBeNull();
    vi.stubEnv("MEMBERS_APK_URL", "http://example.com/app.apk");
    expect(membersDownload()).toBeNull();
    vi.stubEnv("MEMBERS_APK_URL", "not a link");
    expect(membersDownload()).toBeNull();
  });

  it("gives the address and version once set", () => {
    vi.stubEnv("MEMBERS_APK_URL", "https://example.com/aqa-members.apk");
    vi.stubEnv("MEMBERS_APK_VERSION", "1.0.0");
    expect(membersDownload()).toEqual({ url: "https://example.com/aqa-members.apk", version: "1.0.0" });
  });

  it("puts the page link in the invite in both languages only when there is one to give", () => {
    const without = buildMemberInviteMessage("Yanis", "ABCD-EFGH");
    expect(without).toContain("AQA Members");
    expect(without).not.toContain("https://");
    const withLink = buildMemberInviteMessage("Yanis", "ABCD-EFGH", MEMBERS_DOWNLOAD_PAGE_URL);
    expect(withLink.split(MEMBERS_DOWNLOAD_PAGE_URL)).toHaveLength(3);
  });
});
