export const dynamic = "force-dynamic";

import { redirect } from "next/navigation";
import { SettingsDesk } from "@/components/admin/store/SettingsDesk";
import { requireAdminSession } from "@/lib/api-auth";

export default async function StoreSettingsPage() {
  const { session, error } = await requireAdminSession();
  if (error || !session) {
    redirect("/admin/login");
  }

  // The routes check the role again: this only decides which buttons are shown.
  return <SettingsDesk canEdit={session.user.role === "super_admin"} />;
}
