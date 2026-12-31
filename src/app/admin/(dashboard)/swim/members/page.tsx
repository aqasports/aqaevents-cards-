import { redirect } from "next/navigation";

/** The swimmers list is /admin/swim. This older address stays for links and bookmarks. */
export default function SwimMembersPage() {
  redirect("/admin/swim");
}
